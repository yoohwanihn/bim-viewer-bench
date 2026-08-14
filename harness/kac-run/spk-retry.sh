#!/bin/bash
# glb→xkt 완료 대기 → Speckle 재업로드+임포트(서버 준비 완료 상태, 긴 타임아웃 90분).
# 임포터는 이미 캡(17G+24G) 안에서 가동 중 → 2GB 파싱을 swap으로 흡수(크래시 없음).
exec >>/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/kac-run/spk-retry.log 2>&1
set -u
RUN=/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/kac-run
BENCH=/mnt/c/Users/USER/Downloads/bim-viewer-bench
SPK=$BENCH/harness/speckle
N=kac-merged-2gb; PID=5afef659a1
say(){ echo "[$(date '+%H:%M:%S')] $*"; }

say "glb→xkt 완료 대기…"
while ! grep -q GLB2XKT_DONE "$RUN/glb2xkt2.log" 2>/dev/null; do sleep 30; done
say "glb→xkt 완료 → Speckle 재시도"

up(){ ss -ltn 2>/dev/null | grep -q ":$1 "; }
if ! up 3000; then say "3000 다운 — 재기동 필요(중단)"; echo "FAIL: 서버다운" > "$RUN/spk-status.txt"; exit 1; fi
TOK=$(cat "$SPK/token.txt")

# 모델 재확인/버전 확인
read MID VER < <(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
  -d "{\"query\":\"{project(id:\\\"$PID\\\"){models(limit:100){items{id name versions{totalCount items{id}}}}}}\"}" \
  | python3 -c "import sys,json
d=json.load(sys.stdin)['data']['project']['models']['items']
m=[x for x in d if x['name']=='$N']
print((m[0]['id'] if m else ''), (m[0]['versions']['items'][0]['id'] if m and m[0]['versions']['totalCount']>0 else ''))")
if [ -n "${VER:-}" ]; then say "이미 완료 $VER"; echo "OK version=$VER" > "$RUN/spk-status.txt"; exit 0; fi
[ -z "${MID:-}" ] && MID=$(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
  -d "{\"query\":\"mutation{modelMutations{create(input:{projectId:\\\"$PID\\\",name:\\\"$N\\\"}){id}}}\"}" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['modelMutations']['create']['id'])" 2>/dev/null)

say "업로드 2.35GB (model=$MID, 서버 준비완료 상태)"
BASE=$(wc -l < "$RUN/speckle-importer.log" 2>/dev/null || echo 0)
START=$(date +%s)
ENC=$(python3 -c "import urllib.parse;print(urllib.parse.quote('$N'))")
UP=$(curl -s -o "$RUN/spk-up2.out" -w "%{http_code}" --max-time 1800 -X POST "http://127.0.0.1:3000/api/file/ifc/$PID/$ENC" -H "authorization: Bearer $TOK" -F "file=@${BENCH}/model/$N.ifc;type=application/octet-stream")
say "업로드 HTTP $UP $(head -c 200 "$RUN/spk-up2.out")"

say "임포트 대기(최대 120분, 2GB는 swap으로 느림)"
RES="TIMEOUT"
for i in $(seq 1 720); do
  V=$(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
    -d "{\"query\":\"{project(id:\\\"$PID\\\"){model(id:\\\"$MID\\\"){versions{totalCount items{id}}}}}\"}" \
    | python3 -c "import sys,json;d=json.load(sys.stdin)['data']['project']['model']['versions'];print(d['items'][0]['id'] if d['totalCount']>0 else '')" 2>/dev/null)
  if [ -n "$V" ]; then RES="OK version=$V e2e=$(($(date +%s)-START))s"; break; fi
  if tail -n +$((BASE+1)) "$RUN/speckle-importer.log" 2>/dev/null | grep -qaE "FileimportError|job processing failed|MemoryError|Killed"; then
    RES="FAIL: $(tail -n +$((BASE+1)) "$RUN/speckle-importer.log" | grep -aE 'FileimportError|processing failed|MemoryError|Killed' | tail -1 | cut -c1-160)"; break
  fi
  sleep 10
done
say "Speckle 결과: $RES"; echo "$RES model=$MID" > "$RUN/spk-status.txt"
echo "SPK_RETRY_DONE" >> "$RUN/spk-retry.log"
