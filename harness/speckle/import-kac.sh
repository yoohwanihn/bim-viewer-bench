#!/bin/bash
# kac-merged-2gb (2.35GB) Speckle 임포트 — 파일 업로드 관련 최소 서비스만 기동 → 임포트 → 종료.
# 500MB에서도 파이썬 파서가 20GB+로 치솟아 WSL VM을 강제 재시작시킨 이력이 있어(4.5배 파일),
# 메모리 워치독으로 호스트 고갈 직전에 임포터를 죽여 VM 크래시(=세션 붕괴)를 예방한다.
exec >/tmp/kac/spk-orchestrator.log 2>&1
set -u
NODE22=/home/inhwan/.nvm/versions/node/v22.23.2/bin/node
REPO=/home/inhwan/speckle-repo
SPK=/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/speckle
PGBIN=/usr/lib/postgresql/14/bin
PID=5afef659a1
NAME="kac-merged-2gb"
IFC="/mnt/c/Users/USER/Downloads/bim-viewer-bench/model/kac-merged-2gb.ifc"
RESULT=/tmp/kac/spk-result.txt
GUARD_MB=2600                       # available 이 이 아래면 임포터 kill (호스트 여유 확보)
mkdir -p /tmp/kac
say(){ echo "[$(date '+%H:%M:%S')] $*"; }
up(){ ss -ltn 2>/dev/null | grep -q ":$1 "; }
waitp(){ for i in $(seq 1 ${3:-120}); do up "$1" && return 0; sleep 1; done; return 1; }

# python wrapper(venv exec) — 임포터 서브프로세스가 bare `python`을 호출
mkdir -p "$HOME/.local/bin"
printf '#!/bin/sh\nexec %s/packages/ifc-import-service/.venv/bin/python "$@"\n' "$REPO" > "$HOME/.local/bin/python"
chmod +x "$HOME/.local/bin/python"

say "=== 파일 업로드용 코어 기동 (프론트 제외) ==="
up 5433 || { say "PG";    "$PGBIN/pg_ctl" -D /home/inhwan/speckle-pg -l /tmp/kac/pg.log start; waitp 5433 PG 30; }
up 6380 || { say "Redis"; setsid redis-server --port 6380 >/tmp/kac/redis.log 2>&1 & waitp 6380 Redis 15; }
up 9000 || { say "MinIO"; ( cd "$SPK" && MINIO_ROOT_USER=speckle MINIO_ROOT_PASSWORD=speckle123 setsid bin/minio server ./minio-data --address :9000 --console-address :9001 >/tmp/kac/minio.log 2>&1 & ); waitp 9000 MinIO 20; }
up 3000 || { say "서버";  ( cd "$REPO/packages/server" && TSX=true NODE_ENV=development LOG_PRETTY=true setsid "$NODE22" --experimental-strip-types --experimental-transform-types --import ./esmLoader.js ./run.ts >/tmp/kac/speckle-server.log 2>&1 & ); waitp 3000 서버 150; }
pgrep -f "ifc-import-service/.venv/bin/python3 main.py" >/dev/null || { say "임포터"; ( cd "$REPO/packages/ifc-import-service" && PATH="$HOME/.local/bin:$PATH" setsid .venv/bin/python3 main.py >/tmp/kac/speckle-importer.log 2>&1 & ); sleep 3; }
up 3000 || { echo "FAIL: 서버 기동 실패" > "$RESULT"; exit 1; }

TOK=$(cat "$SPK/token.txt")

# 모델 조회/생성 (이름으로 찾고 없으면 생성)
find_mid(){ curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
  -d "{\"query\":\"{project(id:\\\"$PID\\\"){models(limit:100){items{id name versions{totalCount items{id}}}}}}\"}" \
  | python3 -c "import sys,json
d=json.load(sys.stdin)['data']['project']['models']['items']
m=[x for x in d if x['name']=='$NAME']
if m: print(m[0]['id'], (m[0]['versions']['items'][0]['id'] if m[0]['versions']['totalCount']>0 else ''))
else: print('','')"; }

read MID VER < <(find_mid)
if [ -n "${VER:-}" ]; then echo "ALREADY DONE model=$MID version=$VER" > "$RESULT"; say "이미 완료"; exit 0; fi
if [ -z "${MID:-}" ]; then
  say "모델 생성"
  MID=$(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
    -d "{\"query\":\"mutation{modelMutations{create(input:{projectId:\\\"$PID\\\",name:\\\"$NAME\\\"}){id}}}\"}" \
    | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['modelMutations']['create']['id'])" 2>/dev/null)
  say "model_id=$MID"
fi
[ -z "${MID:-}" ] && { echo "FAIL: 모델 생성 실패" > "$RESULT"; exit 1; }

say "=== 업로드 (2.35GB) ==="
BASE=$(wc -l < /tmp/kac/speckle-importer.log 2>/dev/null || echo 0)
START=$(date +%s)
ENC=$(python3 -c "import urllib.parse;print(urllib.parse.quote('$NAME'))")
UPCODE=$(curl -s -o /tmp/kac/up.out -w "%{http_code}" -X POST "http://127.0.0.1:3000/api/file/ifc/$PID/$ENC" \
  -H "authorization: Bearer $TOK" -F "file=@${IFC};type=application/octet-stream")
say "업로드 HTTP $UPCODE $(head -c 160 /tmp/kac/up.out)"

say "=== 임포트 대기 + 메모리 워치독 (최대 40분) ==="
for i in $(seq 1 240); do
  AVAIL=$(free -m | awk '/^Mem:/{print $7}')
  echo "$(date +%H:%M:%S) avail=${AVAIL}MB" >> /tmp/kac/spk-watch.log
  if [ "$AVAIL" -lt "$GUARD_MB" ]; then
    say "!! available ${AVAIL}MB < ${GUARD_MB}MB → 임포터 kill (VM 크래시 예방)"
    pkill -9 -f "job_processor.py"; pkill -9 -f "ifcopenshell"; pkill -9 -f "ifc-import-service"
    echo "FAIL(OOM_GUARD): available ${AVAIL}MB — 2.35GB 파싱이 호스트 메모리 초과, 안전 중단" > "$RESULT"
    exit 1
  fi
  V=$(curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
    -d "{\"query\":\"{project(id:\\\"$PID\\\"){model(id:\\\"$MID\\\"){versions{totalCount items{id}}}}}\"}" \
    | python3 -c "import sys,json;d=json.load(sys.stdin)['data']['project']['model']['versions'];print(d['items'][0]['id'] if d['totalCount']>0 else '')" 2>/dev/null)
  if [ -n "$V" ]; then
    PARSE=$(tail -n +$((BASE+1)) /tmp/kac/speckle-importer.log | grep -a FileimportSuccess | tail -1 | grep -oE "parse_duration_seconds=[0-9.]+" | cut -d= -f2)
    echo "SUCCESS model=$MID version=$V parse=${PARSE}s e2e=$(($(date +%s)-START))s" > "$RESULT"
    say "완료 $V"; exit 0
  fi
  if tail -n +$((BASE+1)) /tmp/kac/speckle-importer.log | grep -qaE "Killed|exit code 127|FileimportError|job processing failed"; then
    echo "FAIL: $(tail -n +$((BASE+1)) /tmp/kac/speckle-importer.log | grep -aE 'Killed|exit code|FileimportError|processing failed' | tail -1 | cut -c1-160)" > "$RESULT"
    say "실패"; exit 1
  fi
  up 3000 || { say "서버 재기동"; ( cd "$REPO/packages/server" && TSX=true NODE_ENV=development LOG_PRETTY=true setsid "$NODE22" --experimental-strip-types --experimental-transform-types --import ./esmLoader.js ./run.ts >/tmp/kac/speckle-server.log 2>&1 & ); waitp 3000 서버 60; }
  sleep 10
done
echo "TIMEOUT: 40분 내 미완" > "$RESULT"; say "타임아웃"
