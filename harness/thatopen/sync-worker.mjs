// fragments 워커 자체 호스팅 동기화 스크립트
// ------------------------------------------------------------------
// 목적: FragmentsModels.getWorker()는 런타임에 unpkg CDN에서 워커를 fetch한다.
//   - eGov 폐쇄망(망분리)에서 이 fetch가 실패 → 뷰어가 모델을 하나도 못 연다.
//   - 외부 CDN 런타임 의존 = 공공 보안성 검토 반려 사유(공급망 취약점).
// 해결: 라이브러리와 "버전이 일치하는" 워커를 node_modules에서 web/로 복사해
//   같은 오리진에서 서빙한다. 뷰어는 new URL("./fragments-worker.mjs", import.meta.url)로 로드.
// 사용: `node sync-worker.mjs` (fragments 버전 올릴 때마다 재실행)
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "node_modules/@thatopen/fragments/package.json"), "utf8"));
const src = path.join(root, "node_modules/@thatopen/fragments/dist/Worker/worker.mjs");
const dst = path.join(root, "web/fragments-worker.mjs");

if (!fs.existsSync(src)) {
  console.error("워커 원본을 찾을 수 없음:", src);
  process.exit(1);
}
fs.copyFileSync(src, dst);
// 사전 압축(.br/.gz) — 서버(web-server.mjs)가 precompressed 우선 서빙 → 첫 요청 압축비용 0.
const raw = fs.readFileSync(dst);
const br = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
fs.writeFileSync(dst + ".br", br);
const gz = zlib.gzipSync(raw, { level: 9 });
fs.writeFileSync(dst + ".gz", gz);
// 버전 스탬프 파일 — 라이브러리와 워커 버전 불일치 감지용
fs.writeFileSync(path.join(root, "web/fragments-worker.version"), pkg.version + "\n");
console.log(`fragments worker 동기화 완료: v${pkg.version} → web/fragments-worker.mjs`);
console.log(`  원본 ${(raw.length / 1048576).toFixed(2)}MB · br ${(br.length / 1048576).toFixed(2)}MB · gz ${(gz.length / 1048576).toFixed(2)}MB`);
