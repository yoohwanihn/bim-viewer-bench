#!/bin/bash
# WSL 메모리 상향(26GB) 후 실행: OOM 났던 410MB/500MB 재업로드
set -u
TOK=$(cat /mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/speckle/token.txt)
PID=5afef659a1
DIR="/mnt/c/Users/USER/Downloads/bim-viewer-bench/model"
LOG="/tmp/speckle-importer.log"
GQL="http://127.0.0.1:3000/graphql"
RES="/tmp/spk-remaining-results.txt"
: > "$RES"; echo "시작 $(date '+%H:%M:%S')  가용메모리: $(free -h|awk '/Mem:/{print $7}')" >> "$RES"

MODELS=("용담제1수력" "충주댐-제1발전소")

for NAME in "${MODELS[@]}"; do
  IFC="$DIR/$NAME.ifc"
  MB=$(python3 -c "import os;print(round(os.path.getsize('$IFC')/1048576,1))")
  ENC=$(python3 -c "import urllib.parse;print(urllib.parse.quote('$NAME'))")
  echo "" >> "$RES"; echo "### $NAME (${MB}MB) $(date '+%H:%M:%S')" >> "$RES"

  # 모델 확보 (없으면 생성)
  MID=$(curl -s -X POST "$GQL" -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
    -d "{\"query\":\"{ project(id:\\\"$PID\\\"){ models{ items{ id name } } } }\"}" \
    | python3 -c "import sys,json;items=json.load(sys.stdin)['data']['project']['models']['items'];print(next((m['id'] for m in items if m['name']=='$NAME'),''))")
  if [ -z "$MID" ]; then
    MID=$(curl -s -X POST "$GQL" -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
      -d "{\"query\":\"mutation(\$in:CreateModelInput!){ modelMutations{ create(input:\$in){ id } } }\",\"variables\":{\"in\":{\"projectId\":\"$PID\",\"name\":\"$NAME\"}}}" \
      | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['modelMutations']['create']['id'])")
    echo "  모델 생성 id=$MID" >> "$RES"
  else
    echo "  기존 모델 id=$MID" >> "$RES"
  fi

  BEFORE=$(wc -l < "$LOG"); START=$(date +%s)
  UP=$(curl -s -w "\nHTTP %{http_code} 전송%{time_total}s" -X POST "http://127.0.0.1:3000/api/file/ifc/$PID/$ENC" \
    -H "authorization: Bearer $TOK" -F "file=@${IFC};type=application/octet-stream")
  echo "  업로드: $(echo "$UP"|tail -1)" >> "$RES"

  VER=""; FAIL=""
  for i in $(seq 1 600); do
    VER=$(curl -s -X POST "$GQL" -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
      -d "{\"query\":\"{ project(id:\\\"$PID\\\"){ model(id:\\\"$MID\\\"){ versions{ totalCount items{ id } } } } }\"}" \
      | python3 -c "import sys,json;d=json.load(sys.stdin)['data']['project']['model']['versions'];print(d['items'][0]['id'] if d['totalCount']>0 else '')" 2>/dev/null)
    [ -n "$VER" ] && break
    if tail -n +$((BEFORE+1)) "$LOG" | grep -qaE "FileimportError|job processing failed|Killed"; then
      FAIL=$(tail -n +$((BEFORE+1)) "$LOG" | grep -aE "FileimportError|Killed" | head -1 | cut -c1-140); break
    fi
    sleep 5
  done
  END=$(date +%s)
  if [ -n "$VER" ]; then
    PARSE=$(tail -n +$((BEFORE+1)) "$LOG" | grep -a "FileimportSuccess" | tail -1 | grep -oE "parse_duration_seconds=[0-9.]+" | cut -d= -f2)
    PEAKMEM=$(free -m|awk '/Mem:/{print $3}')
    echo "  ✅ 성공  version=$VER  parse=${PARSE}s  e2e=$((END-START))s  현재used=${PEAKMEM}MB" >> "$RES"
    echo "CSVROW,$NAME,$MB,success,$PARSE,$((END-START)),$VER" >> "$RES"
  else
    echo "  ❌ 실패  $FAIL  (경과 $((END-START))s)" >> "$RES"
    echo "CSVROW,$NAME,$MB,FAIL,,,," >> "$RES"
  fi
done
echo "" >> "$RES"; echo "종료 $(date '+%H:%M:%S')" >> "$RES"
cat "$RES"
