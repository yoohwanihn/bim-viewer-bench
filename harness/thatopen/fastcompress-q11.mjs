// 최고품질 사전압축 (brotli q11 + gzip q9) — 다른 모델과 동일 기준.
import fs from "node:fs"; import zlib from "node:zlib";
for(const fp of process.argv.slice(2)){
  if(!fs.existsSync(fp)){ console.log("skip(없음):", fp); continue; }
  const buf = fs.readFileSync(fp);
  const t0 = Date.now();
  const br = zlib.brotliCompressSync(buf, { params:{
    [zlib.constants.BROTLI_PARAM_QUALITY]:11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]:buf.length } });
  fs.writeFileSync(fp+".br", br);
  const gz = zlib.gzipSync(buf, { level:9 });
  fs.writeFileSync(fp+".gz", gz);
  console.log(`${fp.split("/").pop()}: ${(buf.length/1048576).toFixed(1)}MB → br(q11) ${(br.length/1048576).toFixed(1)}MB / gz(q9) ${(gz.length/1048576).toFixed(1)}MB (${((Date.now()-t0)/1000).toFixed(0)}s)`);
}
