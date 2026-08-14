#!/bin/bash
# master2의 (D) 서버기동 진입을 감지하면 마스터를 멈추고, 혹시 기동된 뷰어 서버(8090/8092/8081)만 정리.
# A/B/C(변환·Speckle 임포트) 결과와 그 인프라(PG/Redis/MinIO/3000)는 보존.
RUN=/mnt/c/Users/USER/Downloads/bim-viewer-bench/harness/kac-run
LOG=$RUN/master2.log
while true; do
  if grep -q "── (D) 뷰어 서버 기동 ──" "$LOG" 2>/dev/null; then
    # 마스터 프로세스 트리 종료(그 이후 서버기동/기타 스킵)
    pkill -9 -f "master2-kac.sh"
    sleep 1
    # (D)가 띄웠을 수 있는 뷰어/프론트 서버만 정리
    pkill -9 -f "thatopen/web-server.mjs" 2>/dev/null
    pkill -9 -f "xeokit/web-server.mjs" 2>/dev/null
    pkill -9 -f "frontend-2/.output/server/index.mjs" 2>/dev/null
    echo "[$(date '+%H:%M:%S')] (D) 감지 → 마스터 정지, 뷰어 서버 미기동 상태로 정지" >> "$RUN/stop-guard.log"
    echo "STOPPED_BEFORE_D" >> "$RUN/stop-guard.log"
    break
  fi
  grep -q "MASTER2_DONE" "$LOG" 2>/dev/null && { echo "이미 완료됨" >> "$RUN/stop-guard.log"; break; }
  pgrep -f "master2-kac.sh" >/dev/null || { echo "마스터 종료됨(감지불가)" >> "$RUN/stop-guard.log"; break; }
  sleep 3
done
