# Speckle 벤치 상태 (WSL 재시작 대비 영구 메모)

## 접속
- 허브: http://22.0.0.109:8090/hub.html  |  Speckle 앱: http://22.0.0.109:8081  |  API :3000  |  xeokit :8092
- (호스트 로컬도 동일 IP로 접속 권장. hub는 location.hostname 자동 인식)
- 계정: test@test.test / Test123$
- PAT(영구): `harness/speckle/token.txt` (재시작 후에도 유효)
- 프로젝트: **5afef659a1** ("BIM 뷰어 벤치", 공개)

## LAN 공유 (타 사용자 접근)
- WSL2는 NAT(172.25.x) 뒤 → Windows가 22.0.0.109:포트 → WSL로 포워딩 필요.
- **관리자 PowerShell에서**: `harness/speckle/setup-lan.ps1` 실행 (포트 3000/8081/8090/8092 포워딩+방화벽). WSL IP 자동탐지, 재부팅으로 IP 바뀌면 재실행.
- 서비스 바인딩: 서버 `.env` BIND_ADDRESS=0.0.0.0, 프론트 HOST=0.0.0.0. 뷰어(8090/8092)는 기본 전체 바인딩.
- 프론트 origin 분리: 브라우저=NUXT_PUBLIC_API_ORIGIN(22.0.0.109:3000), **SSR=NUXT_PUBLIC_BACKEND_API_ORIGIN(127.0.0.1:3000)** ← 이거 없으면 SSR이 외부IP 호출로 42초 행.

## 프론트엔드 = 프로덕션 빌드
- dev(nuxt dev)는 Vite 온디맨드 컴파일로 뷰어 로딩 매우 느림 → `nuxt build`로 `.output` 생성.
- 실행: `.output/server/index.mjs` (start-stack.sh가 .output 있으면 자동 우선 실행, HOST=0.0.0.0).
- 재빌드 필요시: `cd packages/frontend-2 && NODE_OPTIONS=--max-old-space-size=8192 node node_modules/nuxt/bin/nuxt.mjs build`

## 인프라 (Docker 없음, 네이티브)
- Postgres 5433: 클러스터 `/home/inhwan/speckle-pg` (Linux fs=영구)
- Redis 6380 / MinIO 9000(data: `harness/speckle/minio-data`=영구) / 콘솔 9001
- 서버: `speckle-repo/packages/server` (node22)
- 임포터: `speckle-repo/packages/ifc-import-service/.venv/bin/python3 main.py`
- 프론트: `speckle-repo/packages/frontend-2` Nuxt :8081

## 모델 임포트 현황 (4/5 성공)
| 모델 | MB | 상태 | model_id | version | parse | objects |
|---|---|---|---|---|---|---|
| 용담본댐 | 65.6 | ✅ | 99b4ae9e29 | c8e0c9588f | 17.7s | 56,636 |
| 충주본댐 | 161.8 | ✅ | 9bcc5c7cee | 75691f8715 | 65.1s | 165,629 |
| 운문댐-보조여수로 | 361.4 | ✅ | 95462dc370 | ad0075d072 | 160.0s | 339,530 |
| 용담제1수력 | 409.6 | ✅ | 3695c66090 | 5e2b89abea | (미측정,로그유실) | - |
| 충주댐-제1발전소 | 499.5 | ⚠️ WSL 크래시 | 47ad580efc(빈) | - | - | - |

## 500MB 크래시 이력 / 현재 조치
- 15GB WSL: 410MB가 python 14GB → 커널 OOM Kill.
- 26GB WSL: 500MB 파싱이 20GB+로 치솟아 **Windows 호스트 고갈 → WSL VM 강제 재시작("튕김")**. /tmp 전부 소실.
- **현재 조치**: `.wslconfig`를 **memory=20GB, swap=32GB로 낮춤**. 호스트에 12GB 남겨 튕김 방지. **wsl --shutdown 필요.**

## 핵심 수정사항(스크립트에 반영됨)
- 서버: `TSX=true NODE_ENV=development` env 필수(없으면 dist/ 참조 크래시)
- 임포터 서브프로세스: bare `python job_processor.py` → `~/.local/bin/python` **wrapper**(venv exec) 필요(심볼릭 링크는 venv 유실). start-core.sh가 자동 생성.
- 한글 브랜치명은 URL 인코딩 필수(안 하면 400).

## 재시작 절차 (500MB 재시도)
1. Windows PowerShell/CMD: `wsl --shutdown`  (10초 후 재진입)
2. `free -h`로 Mem total ≈ 20Gi 확인
3. `bash harness/speckle/import-chungju.sh`를 setsid로 실행(코어 기동+업로드+대기 자동):
   `setsid bash harness/speckle/import-chungju.sh </dev/null & disown`
4. `cat /tmp/chungju-result.txt`로 결과 확인 (SUCCESS/FAIL)
5. 성공 시 hub.html 표 5/5로 갱신 / 실패(OOM) 시 4/5로 문서화 — 어느 쪽이든 머신은 안 튕김
6. 뷰어까지 필요하면 `bash harness/speckle/start-stack.sh` (프론트/뷰어 포함 전체)
