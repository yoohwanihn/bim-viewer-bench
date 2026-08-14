#!/bin/bash
# wsl --shutdown 재시작 후: Speckle 코어 기동 → 타임아웃 상향 → 재임포트(캡 24G, RAM 위주 → 빠름)
exec >/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/kac-run/resume.log 2>&1
set -u
RUN=/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/kac-run
BENCH=/mnt/c/Users/USER/Downloads/bim-viewer-bench
SPK=$BENCH/harness/speckle
REPO=/home/inhwan/speckle-repo
NODE22=/home/inhwan/.nvm/versions/node/v22.23.2/bin/node
PGBIN=/usr/lib/postgresql/14/bin
N=kac-merged-2gb; PID=5afef659a1
say(){ echo "[$(date '+%H:%M:%S')] $*"; }
up(){ ss -ltn 2>/dev/null | grep -q ":$1 "; }
waitp(){ for i in $(seq 1 ${3:-150}); do up "$1" && return 0; sleep 1; done; return 1; }

say "=== WSL 메모리 확인 ==="; free -g | awk '/^Mem:/{print "  WSL RAM:",$2"GB"}'

mkdir -p "$HOME/.local/bin"
printf '#!/bin/sh\nexec %s/packages/ifc-import-service/.venv/bin/python "$@"\n' "$REPO" > "$HOME/.local/bin/python"; chmod +x "$HOME/.local/bin/python"

up 5433 || { say "PG";    "$PGBIN/pg_ctl" -D /home/inhwan/speckle-pg -l "$RUN/pg.log" start; waitp 5433 PG 30; }
up 6380 || { say "Redis"; setsid redis-server --port 6380 >"$RUN/redis.log" 2>&1 & waitp 6380 Redis 15; }
up 9000 || { say "MinIO"; ( cd "$SPK" && MINIO_ROOT_USER=speckle MINIO_ROOT_PASSWORD=speckle123 setsid bin/minio server ./minio-data --address :9000 --console-address :9001 >"$RUN/minio.log" 2>&1 & ); waitp 9000 MinIO 20; }
up 3000 || { say "서버"; ( cd "$REPO/packages/server" && TSX=true NODE_ENV=development LOG_PRETTY=true setsid "$NODE22" --experimental-strip-types --experimental-transform-types --import ./esmLoader.js ./run.ts >"$RUN/speckle-server.log" 2>&1 & ); waitp 3000 서버 150; }
# GraphQL 완전준비 대기
for i in $(seq 1 120); do curl -s --max-time 5 -X POST http://127.0.0.1:3000/graphql -H 'content-type: application/json' -d '{"query":"{serverInfo{version}}"}' 2>/dev/null | grep -q version && break; sleep 2; done
say "서버 준비완료"
# 임포터: 큰 RAM 활용 → 캡 24G(대부분 RAM), swap 안전망
pkill -9 -f "ifc-import-service.*main.py" 2>/dev/null; sleep 1
say "임포터 기동(캡 24G)"
( cd "$REPO/packages/ifc-import-service" && PATH="$HOME/.local/bin:$PATH" \
  setsid systemd-run --user --scope -p MemoryMax=17G -p MemorySwapMax=30G --quiet \
  .venv/bin/python3 main.py >"$RUN/speckle-importer.log" 2>&1 & ); sleep 4

TOK=$(cat "$SPK/token.txt"); MID=fe73dd6891
# 기존 대기 job 정리(중복 방지)
export PGPASSWORD=speckle
psql -h 127.0.0.1 -p 5433 -U speckle -d speckle -c "UPDATE background_jobs SET status='failed' WHERE status IN ('queued','processing') AND \"jobType\"='fileImport';" 2>/dev/null

say "업로드 2.35GB"
ENC=$(python3 -c "import urllib.parse;print(urllib.parse.quote('$N'))")
BASE=$(wc -l < "$RUN/speckle-importer.log" 2>/dev/null || echo 0)
START=$(date +%s)
UP=$(curl -s -o "$RUN/spk-up5.out" -w "%{http_code}" --max-time 1800 -X POST "http://127.0.0.1:3000/api/file/ifc/$PID/$ENC" -H "authorization: Bearer $TOK" -F "file=@${BENCH}/model/$N.ifc;type=application/octet-stream")
say "업로드 HTTP $UP : $(head -c 160 "$RUN/spk-up5.out")"

say "임포트 대기(최대 90분, 이번엔 RAM 위주라 빠름)"
RES="TIMEOUT"
for i in $(seq 1 540); do
  V=$(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
    -d "{\"query\":\"{project(id:\\\"$PID\\\"){model(id:\\\"$MID\\\"){versions{totalCount items{id}}}}}\"}" \
    | python3 -c "import sys,json;d=json.load(sys.stdin)['data']['project']['model']['versions'];print(d['items'][0]['id'] if d['totalCount']>0 else '')" 2>/dev/null)
  [ -n "$V" ] && { RES="OK version=$V e2e=$(($(date +%s)-START))s"; break; }
  if tail -n +$((BASE+1)) "$RUN/speckle-importer.log" 2>/dev/null | grep -qaE "FileimportError|job processing failed|MemoryError|Killed|timed out|Traceback"; then
    RES="FAIL: $(tail -n +$((BASE+1)) "$RUN/speckle-importer.log" | grep -aE 'FileimportError|processing failed|MemoryError|Killed|timed out' | tail -1 | cut -c1-160)"; break
  fi
  sleep 10
done
say "결과: $RES"; echo "$RES model=$MID" > "$RUN/spk-status.txt"
echo "RESUME_DONE" >> "$RUN/resume.log"
