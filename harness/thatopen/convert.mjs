// IFC → .frag 오프라인 변환 (서버측 = Node, web-ifc WASM). 변환시간·크기·압축률 로깅.
import { IfcImporter } from "@thatopen/fragments";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

const inPath = process.argv[2];
const outPath = process.argv[3] || inPath.replace(/\.ifc$/i, ".frag");
if (!inPath) { console.error("usage: node convert.mjs <in.ifc> [out.frag]"); process.exit(1); }

const wasmDir = path.resolve("node_modules/web-ifc/") + "/";
const importer = new IfcImporter();
importer.wasm = { path: wasmDir, absolute: true };
// (fragments는 web-ifc COORDINATE_TO_ORIGIN을 무시하고 자체 재중심을 하므로 여기선 설정 불필요.
//  외곽선 정렬은 build-fragx-edges에서 "요소별 배치를 double로 정밀 계산 + 기준점 상대 저장"으로 맞춘다.)

// readFileSync는 내부 가드로 2GiB를 넘기지 못한다(ERR_FS_FILE_TOO_LARGE).
// 2GB급 IFC 스트레스 테스트를 위해 미리 할당한 버퍼에 청크로 직접 읽어 우회한다.
function readWholeFile(p) {
  const size = fs.statSync(p).size;
  if (size <= 2 ** 31 - 1) return new Uint8Array(fs.readFileSync(p));
  const buf = Buffer.allocUnsafe(size);
  const fd = fs.openSync(p, "r");
  try {
    const CHUNK = 1 << 30;                       // 1GiB씩 (readSync도 2GiB 초과 요청 불가)
    let off = 0;
    while (off < size) {
      const n = fs.readSync(fd, buf, off, Math.min(CHUNK, size - off), off);
      if (n <= 0) break;
      off += n;
    }
    if (off !== size) throw new Error(`읽기 불완전: ${off}/${size}`);
  } finally { fs.closeSync(fd); }
  return new Uint8Array(buf.buffer, buf.byteOffset, size);
}

const bytes = readWholeFile(inPath);
const inMB = bytes.length / 1048576;
process.stderr.write(`input: ${path.basename(inPath)}  ${inMB.toFixed(1)} MB\n`);

let lastPct = -1;
const t0 = performance.now();
const frag = await importer.process({
  bytes,
  progressCallback: (p) => {
    const pct = Math.floor(p * 100);
    if (pct !== lastPct && pct % 10 === 0) { process.stderr.write(`  ...${pct}%\n`); lastPct = pct; }
  },
});
const secs = (performance.now() - t0) / 1000;

fs.writeFileSync(outPath, frag);
const outMB = frag.length / 1048576;
const mem = process.memoryUsage();
console.log(JSON.stringify({
  input: path.basename(inPath), inputMB: +inMB.toFixed(1),
  outputFrag: path.basename(outPath), outputMB: +outMB.toFixed(2),
  compressionX: +(inMB / outMB).toFixed(1),
  convertSec: +secs.toFixed(1),
  rssPeakMB: +(mem.rss / 1048576).toFixed(0),
}, null, 2));
