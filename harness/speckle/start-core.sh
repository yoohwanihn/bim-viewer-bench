#!/bin/bash
# Speckle 임포트 코어만 (프론트/뷰어 제외) — 대용량 임포트 메모리 확보용
set -u
NODE22=/home/inhwan/.nvm/versions/node/v22.23.2/bin/node
REPO=/home/inhwan/speckle-repo
PGBIN=/usr/lib/postgresql/14/bin
LOG=/tmp
# python wrapper (임포터 서브프로세스 bare `python` 대응)
mkdir -p "$HOME/.local/bin"
printf '#!/bin/sh\nexec %s/packages/ifc-import-service/.venv/bin/python "$@"\n' "$REPO" > "$HOME/.local/bin/python"
chmod +x "$HOME/.local/bin/python"

wait_port(){ local t=${3:-60}; for i in $(seq 1 "$t"); do ss -ltn 2>/dev/null|grep -q ":$1 "&&{ echo "  ✅ $2 (:$1)";return 0;}; sleep 1; done; echo "  ✗ $2 (:$1) 타임아웃"; return 1; }
up(){ ss -ltn 2>/dev/null | grep -q ":$1 "; }

echo "1) Postgres :5433"; up 5433 && echo "  이미" || { "$PGBIN/pg_ctl" -D /home/inhwan/speckle-pg -l "$LOG/pg.log" start; wait_port 5433 PG 30; }
echo "2) Redis :6380";    up 6380 && echo "  이미" || { setsid redis-server --port 6380 >"$LOG/redis.log" 2>&1 & wait_port 6380 Redis 15; }
echo "3) MinIO :9000";    up 9000 && echo "  이미" || { ( cd "$REPO/../.." 2>/dev/null; cd /mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/speckle && MINIO_ROOT_USER=speckle MINIO_ROOT_PASSWORD=speckle123 setsid bin/minio server ./minio-data --address :9000 --console-address :9001 >"$LOG/minio.log" 2>&1 & ); wait_port 9000 MinIO 20; }
echo "4) Speckle 서버 :3000"; up 3000 && echo "  이미" || { ( cd "$REPO/packages/server" && TSX=true NODE_ENV=development LOG_PRETTY=true setsid "$NODE22" --experimental-strip-types --experimental-transform-types --import ./esmLoader.js ./run.ts >"$LOG/speckle-server.log" 2>&1 & ); wait_port 3000 서버 120; }
echo "5) 임포터"; pgrep -f "ifc-import-service/.venv/bin/python3 main.py" >/dev/null && echo "  이미" || { ( cd "$REPO/packages/ifc-import-service" && PATH="$HOME/.local/bin:$PATH" setsid .venv/bin/python3 main.py >"$LOG/speckle-importer.log" 2>&1 & ); sleep 2; echo "  기동"; }

# 토큰 복원
SPK=/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/speckle
PAT=$(cat "$SPK/token.txt" 2>/dev/null)
if [ -n "$PAT" ] && curl -s -X POST http://127.0.0.1:3000/graphql -H "authorization: Bearer $PAT" -H 'content-type: application/json' -d '{"query":"{project(id:\"5afef659a1\"){name}}"}' 2>/dev/null | grep -q '"name"'; then
  echo "$PAT" > /tmp/spk-token.txt; echo "5afef659a1" > /tmp/spk-proj.txt; echo "  ✅ 토큰 복원"
else echo "  ⚠ 토큰 확인 필요"; fi
echo "코어 준비 완료. 메모리: $(free -h|awk '/Mem:/{print $3\"/\"$2}')"
