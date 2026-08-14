#!/bin/bash
RUN=/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/kac-run
BENCH=/mnt/c/Users/USER/Downloads/bim-viewer-bench
XE=$BENCH/harness/xeokit
NODE22=/home/inhwan/.nvm/versions/node/v22.23.2/bin/node
s=$(date +%s)
cd "$XE"
systemd-run --user --scope -p MemoryMax=17G -p MemorySwapMax=24G --quiet \
  $NODE22 --max-old-space-size=15000 node_modules/@xeokit/xeokit-convert/convert2xkt.js \
  -s "$RUN/kac-merged-2gb.glb" -o "$BENCH/converted/xkt/kac-merged-2gb.xkt" > "$RUN/glb2xkt2.log" 2>&1
rc=$?
XKTMB=$(python3 -c "import os;p='$BENCH/converted/xkt/kac-merged-2gb.xkt';print(round(os.path.getsize(p)/1048576,1) if os.path.exists(p) else 0)")
echo "{\"rc\":$rc,\"sec\":$(( $(date +%s)-s )),\"xktMB\":$XKTMB}" > "$RUN/xkt2-status.txt"
if [ "$XKTMB" != "0" ] && [ "$rc" = "0" ]; then
  cp "$BENCH/converted/xkt/kac-merged-2gb.xkt" "$XE/web/data/kac-merged-2gb.xkt"
fi
echo "GLB2XKT_DONE" >> "$RUN/glb2xkt2.log"
