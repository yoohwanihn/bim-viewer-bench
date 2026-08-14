# BIM 뷰어 배포 유의사항 — Nginx(웹서버) + Tomcat(WAS)

eGov(폐쇄망) 환경에 thatopen 기반 BIM 뷰어를 반입할 때 **웹서버(Nginx)**·**WAS(Tomcat)** 각각에서
챙겨야 할 설정을 정리한다. 근거는 실제 서빙 자산(`web/`)과 벤치 서버(`web-server.mjs`)의 동작이다.

> 검증된 전제: 이 뷰어는 **`crossOriginIsolated=false`(SharedArrayBuffer 미정의)에서도 정상 로드**된다.
> 즉 **COOP/COEP 헤더는 필수가 아니다**(아래 5.1 참고). 워커는 `sync-worker.mjs`로 **자체 호스팅**한다(unpkg 의존 제거 완료).

---

## 0. 아키텍처 권장

정적 자산(워커·번들·모델·wasm)은 **Nginx가 직접 서빙**하고, 동적(JSP/eGov API)만 Tomcat으로 프록시한다.
- 대용량 바이너리(.fragx 최대 2GB)를 Tomcat이 서빙하면 힙/스레드 부담이 크다. Nginx `sendfile`이 훨씬 유리.
- 사전 압축(.br/.gz) 서빙도 Nginx 쪽이 성숙하다.

```
브라우저 ──▶ Nginx ──┬─▶ (정적) /viewer*, *.js, *.mjs, /webifc/*.wasm, *.fragx  ← Nginx가 직접
                     └─▶ (동적) /app/**, /api/**                                 ← proxy_pass → Tomcat
```

---

## 1. 자산별 요구사항 요약

| 자산 | MIME | 압축(.br/.gz) | 캐시 | 비고 |
|---|---|---|---|---|
| `*.html` | `text/html; charset=utf-8` | ○ | `no-cache`+ETag | 재검증 |
| `*.js`, `*.mjs` (번들·워커) | **`text/javascript`** | ○ | `no-cache`+ETag | **MIME 틀리면 모듈/워커 로드 거부** |
| `fragments-worker.mjs` | **`text/javascript`** | ○(3.12MB→0.25MB) | `no-cache`+ETag | **반드시 same-origin** |
| `*.wasm` (web-ifc) | **`application/wasm`** | ○ | `immutable` 장기 | 틀리면 `instantiateStreaming` 실패 |
| `*.fragx`,`*.frag`,`*.xkt` | `application/octet-stream` | ○ | `immutable` 장기 | 대용량(최대 2GB) |
| `*.data`,`*.webifc` | `application/octet-stream` | ○ | `immutable` | web-ifc 보조 파일 |

커스텀 헤더: 진행률 표시용 **`X-Uncompressed-Length`** + `Access-Control-Expose-Headers: X-Uncompressed-Length`.
프록시/웹서버가 이 헤더를 **지우지 않도록** 주의(지우면 로딩 진행률만 안 보임, 동작은 정상).

---

## 2. Nginx 유의사항

### 2.1 MIME (필수)
Tomcat뿐 아니라 Nginx `mime.types`에도 최신 확장자가 없을 수 있다. `http{}`에 추가:
```nginx
types {
    text/javascript   js mjs;      # .mjs 누락 시 모듈 워커 로드 거부
    application/wasm   wasm;        # 누락 시 스트리밍 컴파일 실패
    application/octet-stream  fragx frag xkt webifc data;
}
```

### 2.2 사전 압축 서빙 (.br/.gz)
```nginx
# ngx_brotli 모듈이 있으면(권장):
brotli_static on;                   # *.br 있으면 그대로 서빙(재압축 0)
# 없으면/추가로:
gzip_static  on;                    # *.gz 있으면 그대로 서빙
gzip on;                            # 사전압축 없는 응답 온더플라이 gzip
gzip_types text/javascript application/wasm application/octet-stream text/html;
gzip_min_length 1024;
```
- `brotli_static`은 **ngx_brotli** 컴파일 필요(없으면 gzip으로 폴백). br/gz 어느 쪽이든 **브라우저가 받는 바이트는 원본과 동일**(무결성 검증 완료).
- **대용량 .fragx도 빌드 시 .br 생성**해 둘 것(온더플라이 brotli는 2GB에서 CPU 부담). `precompress` 스크립트 사용.

### 2.3 대용량(.fragx 최대 2GB) 전송
```nginx
sendfile on;  tcp_nopush on;
output_buffers 4 256k;
# 프록시 경유로 대용량을 내보내는 경우(비권장):
proxy_max_temp_file_size 4096m;   proxy_buffering off;
proxy_read_timeout 600s;          send_timeout 600s;
```
- **Range/206**: 뷰어 로더는 전체 스트리밍 다운로드라 Range 필수 아님. 단 `brotli_static`/`gzip_static`로 서빙되는 파일엔 Range가 적용되지 않는다(압축본 통짜 전송) — 정상.

### 2.4 캐시
```nginx
location ~* \.(fragx|frag|xkt|wasm|data)$ { add_header Cache-Control "public, max-age=31536000, immutable"; }
location ~* \.(html|js|mjs)$              { add_header Cache-Control "no-cache"; etag on; }
add_header Vary "Accept-Encoding";
```
- 번들·워커는 파일명에 버전이 없으므로 **immutable 금지**(no-cache+ETag). 버전 올려도 304 재검증으로 자동 갱신.

### 2.5 커스텀 진행률 헤더 보존
```nginx
proxy_pass_header X-Uncompressed-Length;   # 프록시 시
# add_header가 기존 헤더를 덮지 않도록 always 옵션 등 확인
```

### 2.6 업로드(IFC 원본 업로드 기능이 있을 때만)
```nginx
client_max_body_size 3g;   # 대용량 IFC 업로드 시. 다운로드에는 무관.
```

---

## 3. Tomcat(WAS) 유의사항

### 3.1 MIME (필수 — 가장 흔한 함정)
`conf/web.xml`에 아래가 **없으면** 모듈 워커·wasm이 깨진다(구형 Tomcat 9는 `.mjs`/`.wasm` 매핑 없음):
```xml
<mime-mapping><extension>mjs</extension><mime-type>text/javascript</mime-type></mime-mapping>
<mime-mapping><extension>wasm</extension><mime-type>application/wasm</mime-type></mime-mapping>
<mime-mapping><extension>fragx</extension><mime-type>application/octet-stream</mime-type></mime-mapping>
<mime-mapping><extension>frag</extension><mime-type>application/octet-stream</mime-type></mime-mapping>
<mime-mapping><extension>xkt</extension><mime-type>application/octet-stream</mime-type></mime-mapping>
```
> `.mjs`가 `application/octet-stream`/`text/plain`으로 나가면 **`new Worker(url,{type:"module"})`가 거부** → 뷰어 먹통.
> 한글 경로/파일명 사용 시 `-Dfile.encoding=UTF-8`, Connector `URIEncoding="UTF-8"` 확인(KAC AX 톰캣 한글경로 이슈와 동일 맥락).

### 3.2 정적 서빙을 Tomcat이 직접 할 때만
Nginx가 정적을 처리하면 아래는 불필요. Tomcat이 직접 서빙한다면:
```xml
<!-- conf/web.xml DefaultServlet: 사전압축 우선 서빙 -->
<init-param><param-name>precompressed</param-name><param-value>true</param-value></init-param>
<init-param><param-name>listings</param-name><param-value>false</param-value></init-param>
```
또는 Connector 온더플라이 압축(사전압축 없을 때):
```xml
<Connector port="8080" compression="on"
   compressionMinSize="1024"
   compressibleMimeType="text/javascript,application/wasm,application/octet-stream,text/html"
   URIEncoding="UTF-8" />
```

### 3.3 대용량/타임아웃
- `connectionTimeout`, `keepAliveTimeout` 대용량 전송 시간 고려(600s 등).
- `maxSwallowSize` 업로드 있을 때 조정(`-1`이면 무제한, 보안상 주의).
- Nginx 프록시 뒤라면 실제 정적 전송은 Nginx가 하므로 Tomcat 부담 최소.

---

## 4. COOP/COEP(교차출처 격리) 판단

- **현재 뷰어는 COOP/COEP 불필요**(SharedArrayBuffer 없이도 로드·동작 확인).
- **켜야 하는 경우**: 브라우저에서 IFC→frag 변환(web-ifc **멀티스레드** `web-ifc-mt.wasm`)을 실제로 돌려 성능을 올리려는 경우에만. 이때만 다음 필요:
  ```nginx
  add_header Cross-Origin-Opener-Policy   "same-origin";
  add_header Cross-Origin-Embedder-Policy "require-corp";
  ```
- **부작용(중요)**: COEP를 켜면 **모든 교차출처 리소스가 CORP/CORS 헤더를 요구**해 없으면 차단된다. 폐쇄망이라 자체 호스팅이면 감당 가능하나, 지도 타일·외부 이미지 등을 불러오면 깨질 수 있어 **켜기 전 전수 점검** 필요. 필요 없으면 켜지 말 것.

---

## 5. 공통·보안

- **워커 same-origin 필수**: unpkg fetch 제거 완료(`sync-worker.mjs`). 외부 CDN 런타임 의존 금지(보안성 검토 대비).
- **버전 동기화**: 라이브러리(`@thatopen/fragments`) 버전업 시 `node sync-worker.mjs` 재실행 → `web/fragments-worker.mjs(.br/.gz)` + `.version` 갱신. 라이브러리와 워커 버전 **반드시 일치**.
- **HTTPS 권장**: 워커/wasm은 http에서도 동작하나, 사내 정책상 https + HSTS 권장.
- **디렉터리 리스팅 off**(Nginx `autoindex off`, Tomcat `listings false`).

---

## 6. 반입 후 즉시 검증(curl)

```bash
# 1) 워커 MIME·압축 (반드시 text/javascript)
curl -sI -H "Accept-Encoding: br"   https://HOST/fragments-worker.mjs | grep -iE "content-type|content-encoding"
#   → content-type: text/javascript / content-encoding: br  (또는 gzip)

# 2) br 미지원 클라이언트 폴백(gzip)
curl -sI -H "Accept-Encoding: gzip" https://HOST/fragments-worker.mjs | grep -i content-encoding   # → gzip

# 3) wasm MIME
curl -sI https://HOST/webifc/web-ifc.wasm | grep -i content-type    # → application/wasm

# 4) .mjs/.fragx MIME
curl -sI https://HOST/viewerBplus.js  | grep -i content-type        # → text/javascript
curl -sI https://HOST/<모델>.fragx    | grep -iE "content-type|cache-control"  # → octet-stream / immutable
```

브라우저 콘솔에서:
```js
// 워커가 로컬(같은 오리진)에서 오는지 + 외부 요청 없는지
performance.getEntriesByType("resource").filter(e=>/unpkg|cdn/i.test(e.name))   // → [] 이어야 함
```
