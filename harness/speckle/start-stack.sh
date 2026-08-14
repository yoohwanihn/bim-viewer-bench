#!/bin/bash
# ─────────────────────────────────────────────────────────────
# Speckle 풀스택 (Docker-less) 복구 스크립트
# WSL 재시작 후 실행: bash start-stack.sh
# DB(/home/inhwan/speckle-pg)·MinIO 데이터는 보존됨 → 프로젝트/모델 유지
# ─────────────────────────────────────────────────────────────
set -u
NODE22=/home/inhwan/.nvm/versions/node/v22.23.2/bin/node
REPO=/home/inhwan/speckle-repo
SPK=/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/speckle
BENCH=/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness
PGBIN=/usr/lib/postgresql/14/bin
LOG=/tmp
mkdir -p "$SPK/logs"

# 임포터 서브프로세스가 bare `python job_processor.py`를 쓰므로, PATH에 항상 있는
# ~/.local/bin에 venv python을 exec하는 wrapper를 둔다(심볼릭 링크는 venv 컨텍스트 유실 → 사용 금지).
mkdir -p "$HOME/.local/bin"
cat > "$HOME/.local/bin/python" <<EOF
#!/bin/sh
exec $REPO/packages/ifc-import-service/.venv/bin/python "\$@"
EOF
chmod +x "$HOME/.local/bin/python"

wait_port(){ # $1=port $2=name $3=timeout
  local t=${3:-60}
  for i in $(seq 1 "$t"); do
    ss -ltn 2>/dev/null | grep -q ":$1 " && { echo "  ✅ $2 (:$1) UP"; return 0; }
    sleep 1
  done
  echo "  ✗ $2 (:$1) 타임아웃"; return 1
}
up(){ ss -ltn 2>/dev/null | grep -q ":$1 "; }
# setsid: 새 세션으로 분리해 하니스/세션 teardown의 그룹 시그널을 회피(서비스 영속화)

echo "════ 1) PostgreSQL :5433 ════"
if up 5433; then echo "  이미 실행중"; else
  "$PGBIN/pg_ctl" -D /home/inhwan/speckle-pg -l "$LOG/pg.log" start
  wait_port 5433 Postgres 30
fi

echo "════ 2) Redis :6380 ════"
if up 6380; then echo "  이미 실행중"; else
  setsid redis-server --port 6380 > "$LOG/redis.log" 2>&1 &
  wait_port 6380 Redis 15
fi

echo "════ 3) MinIO :9000 ════"
if up 9000; then echo "  이미 실행중"; else
  ( cd "$SPK" && MINIO_ROOT_USER=speckle MINIO_ROOT_PASSWORD=speckle123 \
    setsid bin/minio server ./minio-data --address :9000 --console-address :9001 \
    > "$LOG/minio.log" 2>&1 & )
  wait_port 9000 MinIO 20
fi

echo "════ 4) Speckle 서버 :3000 ════"
if up 3000; then echo "  이미 실행중"; else
  ( cd "$REPO/packages/server" && \
    TSX=true NODE_ENV=development LOG_PRETTY=true \
    setsid "$NODE22" --experimental-strip-types --experimental-transform-types \
    --import ./esmLoader.js ./run.ts > "$LOG/speckle-server.log" 2>&1 & )
  wait_port 3000 서버 120
fi

echo "════ 5) IFC 임포터 워커 ════"
if pgrep -f "ifc-import-service/main.py" >/dev/null || pgrep -f "ifc-import-service/.venv/bin/python3 main.py" >/dev/null; then
  echo "  이미 실행중"
else
  ( cd "$REPO/packages/ifc-import-service" && \
    PATH="$REPO/packages/ifc-import-service/.venv/bin:$PATH" \
    setsid .venv/bin/python3 main.py > "$LOG/speckle-importer.log" 2>&1 & )
  # ↑ 서브프로세스가 bare `python job_processor.py`를 shell 실행하므로 venv/bin이 PATH에 있어야 함(없으면 exit 127)
  sleep 2; echo "  임포터 기동 (로그 $LOG/speckle-importer.log)"
fi

echo "════ 6) 프론트엔드 :8081 (빌드본 우선, HOST=0.0.0.0) ════"
if up 8081; then echo "  이미 실행중"; else
  FE="$REPO/packages/frontend-2"
  if [ -f "$FE/.output/server/index.mjs" ]; then
    echo "  프로덕션 빌드본 실행(.output)"
    ( cd "$FE" && set -a && . ./.env && set +a && HOST=0.0.0.0 setsid "$NODE22" .output/server/index.mjs > "$LOG/speckle-frontend.log" 2>&1 & )
  else
    echo "  빌드본 없음 → dev 모드(느림)"
    ( cd "$FE" && setsid "$NODE22" node_modules/nuxt/bin/nuxt.mjs dev > "$LOG/speckle-frontend.log" 2>&1 & )
  fi
  wait_port 8081 프론트 120
fi

echo "════ 7) 뷰어 정적서버 :8090(ThatOpen) :8092(xeokit) ════"
if up 8090; then echo "  8090 이미 실행중"; else
  ( cd "$BENCH/thatopen" && setsid "$NODE22" web-server.mjs > "$LOG/vs8090.log" 2>&1 & )
  wait_port 8090 ThatOpen허브 15
fi
if up 8092; then echo "  8092 이미 실행중"; else
  ( cd "$BENCH/xeokit" && setsid "$NODE22" web-server.mjs > "$LOG/vs8092.log" 2>&1 & )
  wait_port 8092 xeokit 15
fi

echo "════ 8) 재로그인 → 새 토큰 발급 ════"
# /tmp는 재시작으로 초기화됨. test@test.test로 재로그인해 토큰 재발급.
sleep 3
TOK=$("$NODE22" -e '
const http=require("http");
function gql(q,v,tok){return new Promise((res,rej)=>{
  const body=JSON.stringify({query:q,variables:v||{}});
  const req=http.request("http://127.0.0.1:3000/graphql",{method:"POST",
    headers:{"content-type":"application/json",...(tok?{authorization:"Bearer "+tok}:{})}},r=>{
    let d="";r.on("data",c=>d+=c);r.on("end",()=>res(JSON.parse(d)));});
  req.on("error",rej);req.write(body);req.end();});}
(async()=>{
  // 비밀번호 로그인 → challenge/token 흐름은 앱마다 다르므로, 여기선 개인 액세스 토큰을 이미 가진 경우 재사용.
  // 우선 로컬 저장 토큰이 있으면 검증
  const fs=require("fs");
  let saved=null; try{saved=fs.readFileSync("'"$SPK"'/token.txt","utf8").trim();}catch{}
  if(saved){const r=await gql("{activeUser{email}}",{},saved);
    if(r.data&&r.data.activeUser){console.log(saved);return;}}
  console.log("");
})().catch(()=>console.log(""));
')
if [ -n "$TOK" ]; then
  echo "$TOK" > /tmp/spk-token.txt
  echo "  ✅ 저장된 토큰 유효 → /tmp/spk-token.txt 복원"
else
  echo "  ⚠ 토큰 재발급 필요: 브라우저(http://localhost:8081)에서 test@test.test 로그인 후"
  echo "     계정설정 > Access Token 생성하거나, 자동 로그인 스크립트 재실행."
fi
# 프로젝트 ID 복원
echo "5afef659a1" > /tmp/spk-proj.txt
echo ""
echo "════ 완료 ════ 허브: http://localhost:8090/hub.html  |  Speckle앱: http://localhost:8081"
