#!/bin/bash
# 충주댐 500MB 임포트 완주용 자립 오케스트레이터 (setsid로 완전분리 실행)
# 코어 기동(필요시) → 업로드 → 완료대기 → 결과기록. 세션 경계와 무관하게 끝까지 진행.
exec >/tmp/chungju-orchestrator.log 2>&1
set -u
NODE22=/home/inhwan/.nvm/versions/node/v22.23.2/bin/node
REPO=/home/inhwan/speckle-repo
SPK=/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/speckle
PGBIN=/usr/lib/postgresql/14/bin
PID=5afef659a1; MID=47ad580efc
IFC="/mnt/c/Users/USER/Downloads/bim-viewer-bench/model/충주댐-제1발전소.ifc"
RESULT=/tmp/chungju-result.txt
say(){ echo "[$(date '+%H:%M:%S')] $*"; }
up(){ ss -ltn 2>/dev/null | grep -q ":$1 "; }
waitp(){ for i in $(seq 1 ${3:-120}); do up "$1" && return 0; sleep 1; done; return 1; }

# python wrapper
mkdir -p "$HOME/.local/bin"
printf '#!/bin/sh\nexec %s/packages/ifc-import-service/.venv/bin/python "$@"\n' "$REPO" > "$HOME/.local/bin/python"
chmod +x "$HOME/.local/bin/python"

say "=== 코어 확인/기동 ==="
up 5433 || { say "PG 기동"; "$PGBIN/pg_ctl" -D /home/inhwan/speckle-pg -l /tmp/pg.log start; waitp 5433 PG 30; }
up 6380 || { say "Redis 기동"; setsid redis-server --port 6380 >/tmp/redis.log 2>&1 & waitp 6380 Redis 15; }
up 9000 || { say "MinIO 기동"; ( cd "$SPK" && MINIO_ROOT_USER=speckle MINIO_ROOT_PASSWORD=speckle123 setsid bin/minio server ./minio-data --address :9000 --console-address :9001 >/tmp/minio.log 2>&1 & ); waitp 9000 MinIO 20; }
up 3000 || { say "서버 기동"; ( cd "$REPO/packages/server" && TSX=true NODE_ENV=development LOG_PRETTY=true setsid "$NODE22" --experimental-strip-types --experimental-transform-types --import ./esmLoader.js ./run.ts >/tmp/speckle-server.log 2>&1 & ); waitp 3000 서버 150; }
pgrep -f "ifc-import-service/.venv/bin/python3 main.py" >/dev/null || { say "임포터 기동"; ( cd "$REPO/packages/ifc-import-service" && PATH="$HOME/.local/bin:$PATH" setsid .venv/bin/python3 main.py >/tmp/speckle-importer.log 2>&1 & ); sleep 3; }
up 3000 || { echo "FAIL: 서버 기동 실패" > "$RESULT"; exit 1; }

TOK=$(cat "$SPK/token.txt")
# 이미 완료돼 있으면 스킵
V=$(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' -d "{\"query\":\"{project(id:\\\"$PID\\\"){model(id:\\\"$MID\\\"){versions{totalCount items{id}}}}}\"}" | python3 -c "import sys,json;d=json.load(sys.stdin)['data']['project']['model']['versions'];print(d['items'][0]['id'] if d['totalCount']>0 else '')" 2>/dev/null)
if [ -n "$V" ]; then echo "ALREADY DONE version=$V" > "$RESULT"; say "이미 완료 $V"; exit 0; fi

say "=== 업로드 (500MB) ==="
BASE=$(wc -l < /tmp/speckle-importer.log 2>/dev/null || echo 0)
START=$(date +%s)
ENC=$(python3 -c "import urllib.parse;print(urllib.parse.quote('충주댐-제1발전소'))")
UPCODE=$(curl -s -o /tmp/cj-up2.out -w "%{http_code}" -X POST "http://127.0.0.1:3000/api/file/ifc/$PID/$ENC" -H "authorization: Bearer $TOK" -F "file=@${IFC};type=application/octet-stream")
say "업로드 HTTP $UPCODE $(cat /tmp/cj-up2.out | head -c 120)"

say "=== 임포트 대기 (최대 20분) ==="
for i in $(seq 1 120); do
  V=$(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' -d "{\"query\":\"{project(id:\\\"$PID\\\"){model(id:\\\"$MID\\\"){versions{totalCount items{id}}}}}\"}" | python3 -c "import sys,json;d=json.load(sys.stdin)['data']['project']['model']['versions'];print(d['items'][0]['id'] if d['totalCount']>0 else '')" 2>/dev/null)
  if [ -n "$V" ]; then
    PARSE=$(tail -n +$((BASE+1)) /tmp/speckle-importer.log | grep -a FileimportSuccess | tail -1 | grep -oE "parse_duration_seconds=[0-9.]+" | cut -d= -f2)
    GEOM=$(tail -n +$((BASE+1)) /tmp/speckle-importer.log | grep -a "Used .* geometries" | tail -1)
    echo "SUCCESS version=$V parse=${PARSE}s e2e=$(($(date +%s)-START))s $GEOM" > "$RESULT"
    say "완료 $V parse=${PARSE}s"; exit 0
  fi
  if tail -n +$((BASE+1)) /tmp/speckle-importer.log | grep -qaE "Killed|exit code 127|FileimportError|job processing failed"; then
    echo "FAIL: $(tail -n +$((BASE+1)) /tmp/speckle-importer.log | grep -aE 'Killed|exit code|FileimportError|processing failed' | tail -1 | cut -c1-160)" > "$RESULT"
    say "실패"; exit 1
  fi
  # 서버 죽었으면 재기동
  up 3000 || { say "서버 재기동"; ( cd "$REPO/packages/server" && TSX=true NODE_ENV=development LOG_PRETTY=true setsid "$NODE22" --experimental-strip-types --experimental-transform-types --import ./esmLoader.js ./run.ts >/tmp/speckle-server.log 2>&1 & ); waitp 3000 서버 60; }
  sleep 10
done
echo "TIMEOUT: 20분 내 미완" > "$RESULT"; say "타임아웃"
