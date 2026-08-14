#!/bin/bash
# xkt 변환 + 메모리 워치독.
# 2GB IFC의 xkt 변환은 web-ifc WASM + loaders.gl 버퍼로 메모리가 급증해 WSL VM을 통째로
# 강제 재시작시킨 이력이 있다(호스트 고갈). 시스템 available 메모리가 안전선 아래로 떨어지면
# 변환 프로세스를 먼저 죽여 VM 크래시(=/tmp 소실, 세션 붕괴)를 예방한다.
set -u
N=kac-merged-2gb
BENCH=/mnt/c/Users/USER/Downloads/bim-viewer-bench
XE=$BENCH/harness/xeokit
NODE22=/home/inhwan/.nvm/versions/node/v22.23.2/bin/node
LOG=/tmp/kac; mkdir -p "$LOG"
GUARD_MB=2600          # available 이 이 값 아래로 떨어지면 kill (호스트에 여유 남김)

cd "$XE"
s=$(date +%s)
$NODE22 --max-old-space-size=14336 \
  node_modules/@xeokit/xeokit-convert/convert2xkt.js \
  -s "$BENCH/model/$N.ifc" -o "$BENCH/converted/xkt/$N.xkt" > "$LOG/xkt.log" 2>&1 &
PID=$!

KILLED=0
while kill -0 "$PID" 2>/dev/null; do
  AVAIL=$(free -m | awk '/^Mem:/{print $7}')
  echo "$(date +%H:%M:%S) avail=${AVAIL}MB" >> "$LOG/xkt-watch.log"
  if [ "$AVAIL" -lt "$GUARD_MB" ]; then
    echo "!! available ${AVAIL}MB < ${GUARD_MB}MB → 변환 프로세스 kill (VM 크래시 예방)" >> "$LOG/xkt-watch.log"
    kill -9 "$PID" 2>/dev/null
    KILLED=1
    break
  fi
  sleep 3
done
wait "$PID" 2>/dev/null; RC=$?
sec=$(( $(date +%s) - s ))
SZ=0; [ -f "$BENCH/converted/xkt/$N.xkt" ] && SZ=$(stat -c%s "$BENCH/converted/xkt/$N.xkt")
MB=$(python3 -c "print(round($SZ/1048576,2))")
if [ "$KILLED" = "1" ]; then
  echo "{\"step\":\"xkt\",\"rc\":\"OOM_GUARD\",\"sec\":$sec,\"MB\":$MB,\"note\":\"메모리 안전선 초과로 중단\"}" | tee "$LOG/xkt-result.jsonl"
else
  echo "{\"step\":\"xkt\",\"rc\":$RC,\"sec\":$sec,\"MB\":$MB}" | tee "$LOG/xkt-result.jsonl"
fi
