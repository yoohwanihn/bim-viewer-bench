#!/bin/bash
# Speckle 재임포트 v2 — fileSize=bigint 반영. 서버 완전준비 확인 후 업로드(이전 조기업로드 버그 방지).
exec >>/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/kac-run/spk-import2.log 2>&1
set -u
RUN=/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/kac-run
BENCH=/mnt/c/Users/USER/Downloads/bim-viewer-bench
SPK=$BENCH/harness/speckle
REPO=/home/inhwan/speckle-repo
NODE22=/home/inhwan/.nvm/versions/node/v22.23.2/bin/node
N=kac-merged-2gb; PID=5afef659a1
say(){ echo "[$(date '+%H:%M:%S')] $*"; }
up(){ ss -ltn 2>/dev/null | grep -q ":$1 "; }
TOK=$(cat "$SPK/token.txt")

# 서버 재기동(내려가 있으면)
if ! up 3000; then
  say "서버 재기동"
  ( cd "$REPO/packages/server" && TSX=true NODE_ENV=development LOG_PRETTY=true \
    setsid "$NODE22" --experimental-strip-types --experimental-transform-types --import ./esmLoader.js ./run.ts >"$RUN/speckle-server.log" 2>&1 & )
fi
# 포트 바인딩 대기
for i in $(seq 1 150); do up 3000 && break; sleep 1; done
# ★ 완전 준비 대기: GraphQL이 실제 응답할 때까지(포트만 열린 조기상태 회피)
say "서버 완전준비 대기(GraphQL 응답 확인)"
for i in $(seq 1 120); do
  R=$(curl -s --max-time 5 -X POST http://127.0.0.1:3000/graphql -H 'content-type: application/json' -d '{"query":"{serverInfo{version}}"}' 2>/dev/null)
  echo "$R" | grep -q '"version"' && { say "서버 준비완료: $(echo "$R"|head -c 80)"; break; }
  sleep 2
done

# 임포터 살아있나(캡 유지)
pgrep -f "ifc-import-service.*main.py" >/dev/null || {
  say "임포터 재기동(캡 17G+24G)"
  ( cd "$REPO/packages/ifc-import-service" && PATH="$HOME/.local/bin:$PATH" \
    setsid systemd-run --user --scope -p MemoryMax=17G -p MemorySwapMax=24G --quiet \
    .venv/bin/python3 main.py >"$RUN/speckle-importer.log" 2>&1 & ); sleep 4
}

# 모델 확인/생성
read MID VER < <(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
  -d "{\"query\":\"{project(id:\\\"$PID\\\"){models(limit:100){items{id name versions{totalCount items{id}}}}}}\"}" \
  | python3 -c "import sys,json
d=json.load(sys.stdin)['data']['project']['models']['items']
m=[x for x in d if x['name']=='$N']
print((m[0]['id'] if m else ''), (m[0]['versions']['items'][0]['id'] if m and m[0]['versions']['totalCount']>0 else ''))")
if [ -n "${VER:-}" ]; then say "이미 완료 $VER"; echo "OK version=$VER" > "$RUN/spk-status.txt"; exit 0; fi
[ -z "${MID:-}" ] && MID=$(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
  -d "{\"query\":\"mutation{modelMutations{create(input:{projectId:\\\"$PID\\\",name:\\\"$N\\\"}){id}}}\"}" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['modelMutations']['create']['id'])" 2>/dev/null)

say "업로드 2.35GB (model=$MID)"
BASE=$(wc -l < "$RUN/speckle-importer.log" 2>/dev/null || echo 0)
START=$(date +%s)
ENC=$(python3 -c "import urllib.parse;print(urllib.parse.quote('$N'))")
UP=$(curl -s -o "$RUN/spk-up3.out" -w "%{http_code}" --max-time 1800 -X POST "http://127.0.0.1:3000/api/file/ifc/$PID/$ENC" -H "authorization: Bearer $TOK" -F "file=@${BENCH}/model/$N.ifc;type=application/octet-stream")
say "업로드 HTTP $UP : $(head -c 220 "$RUN/spk-up3.out")"

say "임포트 대기(최대 120분)"
RES="TIMEOUT"
for i in $(seq 1 720); do
  V=$(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
    -d "{\"query\":\"{project(id:\\\"$PID\\\"){model(id:\\\"$MID\\\"){versions{totalCount items{id}}}}}\"}" \
    | python3 -c "import sys,json;d=json.load(sys.stdin)['data']['project']['model']['versions'];print(d['items'][0]['id'] if d['totalCount']>0 else '')" 2>/dev/null)
  [ -n "$V" ] && { RES="OK version=$V e2e=$(($(date +%s)-START))s"; break; }
  if tail -n +$((BASE+1)) "$RUN/speckle-importer.log" 2>/dev/null | grep -qaE "FileimportError|job processing failed|MemoryError|Killed|Traceback"; then
    RES="FAIL: $(tail -n +$((BASE+1)) "$RUN/speckle-importer.log" | grep -aE 'FileimportError|processing failed|MemoryError|Killed|Error' | tail -1 | cut -c1-180)"; break
  fi
  sleep 10
done
say "결과: $RES"; echo "$RES model=$MID" > "$RUN/spk-status.txt"
echo "SPK_IMPORT2_DONE" >> "$RUN/spk-import2.log"
