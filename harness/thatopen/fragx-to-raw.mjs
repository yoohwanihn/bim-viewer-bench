// .fragx ver3/4 → ver5 마이그레이션: frag를 raw(압축해제)로 저장한다.
// ------------------------------------------------------------------
// 목적: fragments 워커가 frag를 pako.inflate(단일스레드 JS)로 다시 푸는 비용(대형=수초)을 제거.
//   ver5로 저장 후 뷰어가 fragments.load(buf, {raw:true})로 로드 → 워커 압축해제 생략.
//   전송압축은 서버 brotli가 담당(raw를 직접 brotli하면 이미-deflate된 것보다 압축률↑ → 전송량도 감소).
// 레이아웃(ver4와 동일, frag만 raw):
//   [FRGX][ver=5 u32][origin f64×3][fragLen u32][vertN u32][qmin f32×3][qscale f32×3](64B)
//   [frag(raw)][edges u16×3×vertN][colors u8×3×vertN][rangeCount u32][ranges u32×3]
// 사용: node fragx-to-raw.mjs [--q=9] <a.fragx> [b.fragx ...]
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { pipeline } from "node:stream/promises";

const args = process.argv.slice(2);
let quality = 9;
const files = [];
for (const a of args) {
  if (a.startsWith("--q=")) quality = +a.slice(4);
  else files.push(a);
}
if (!files.length) { console.error("usage: node fragx-to-raw.mjs [--q=9] <file.fragx> ..."); process.exit(1); }

const MB = (n) => (n / 1048576).toFixed(1) + "MB";

async function precompress(file) {
  // 스트리밍 brotli(.br) + gzip(.gz) — 대용량(수백MB~GB) 메모리 폭증 방지
  const stat = fs.statSync(file);
  await pipeline(
    fs.createReadStream(file),
    zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: quality, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: stat.size } }),
    fs.createWriteStream(file + ".br"),
  );
  await pipeline(fs.createReadStream(file), zlib.createGzip({ level: 6 }), fs.createWriteStream(file + ".gz"));
}

for (const f of files) {
  const t0 = Date.now();
  const raw = fs.readFileSync(f);
  if (raw.toString("ascii", 0, 4) !== "FRGX") { console.error(`skip ${f}: FRGX 아님`); continue; }
  const ver = raw.readUInt32LE(4);
  if (ver >= 5) { console.log(`skip ${path.basename(f)}: 이미 ver${ver}`); continue; }
  if (ver < 3) { console.error(`skip ${f}: ver${ver}는 미지원(ver3/4 필요)`); continue; }
  const fragLen = raw.readUInt32LE(32);
  const base = 64;
  const rawFrag = zlib.inflateSync(raw.subarray(base, base + fragLen));  // deflate frag → raw
  const tail = raw.subarray(base + fragLen);                             // edges+colors+ranges 그대로
  const header = Buffer.from(raw.subarray(0, 64));                       // origin/qmin/qscale 유지
  header.writeUInt32LE(5, 4);                                            // ver=5
  header.writeUInt32LE(rawFrag.length, 32);                             // fragLen=raw 길이
  const tmp = f + ".tmp";
  const w = fs.openSync(tmp, "w");
  fs.writeSync(w, header); fs.writeSync(w, rawFrag); fs.writeSync(w, tail);
  fs.closeSync(w);
  fs.renameSync(tmp, f);
  await precompress(f);
  const brMB = fs.statSync(f + ".br").size;
  console.log(`${path.basename(f)}: ver${ver}→5  frag ${MB(fragLen)}→${MB(rawFrag.length)}  파일 ${MB(fs.statSync(f).size)}  .br(q${quality}) ${MB(brMB)}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
