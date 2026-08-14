cd /mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/thatopen
: > /tmp/spk-tti.txt
run(){ echo "=== $2 ===" >> /tmp/spk-tti.txt; timeout 280 node smokeSpeckle.mjs "$1" "$2" >> /tmp/spk-tti.txt 2>&1; }
run 9bcc5c7cee "충주본댐"
run 95462dc370 "운문댐-보조여수로"
run 3695c66090 "용담제1수력"
run 47ad580efc "충주댐-제1발전소"
echo "DONE" >> /tmp/spk-tti.txt
