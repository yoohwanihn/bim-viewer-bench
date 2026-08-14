export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 20 >/dev/null 2>&1
CLI="$1"; OUT=../../converted/xkt; RES=../../results/xeokit-convert.jsonl; : > "$RES"
for f in "충주본댐" "운문댐-보조여수로" "용담제1수력" "충주댐-제1발전소"; do
  s=$(date +%s)
  node --max-old-space-size=10240 "$CLI" -s "../../model/$f.ifc" -o "$OUT/$f.xkt" >/tmp/xkt-$f.log 2>&1
  rc=$?; e=$(( $(date +%s) - s )); sz=$(stat -c%s "$OUT/$f.xkt" 2>/dev/null || echo 0)
  echo "{\"model\":\"$f\",\"rc\":$rc,\"sec\":$e,\"xkt_MB\":$(python3 -c "print(round($sz/1048576,2))")}" | tee -a "$RES"
done
echo "ALL_DONE" >> "$RES"
