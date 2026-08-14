// 대용량(2GB급) 전용 빠른 사전압축. 이미 fragments가 내부 압축한 페이로드라 brotli q11 이득이
// 거의 없고 극도로 느리다 → 서버 런타임과 동일한 brotli q5 + gzip q6로 실용적 압축만 생성.
import fs from "node:fs"; import zlib from "node:zlib";
for(const fp of process.argv.slice(2)){
  const buf = fs.readFileSync(fp);
  const t0 = Date.now();
  const br = zlib.brotliCompressSync(buf, { params:{
    [zlib.constants.BROTLI_PARAM_QUALITY]:5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]:buf.length } });
  fs.writeFileSync(fp+".br", br);
  const gz = zlib.gzipSync(buf, { level:6 });
  fs.writeFileSync(fp+".gz", gz);
  console.log(`${fp.split("/").pop()}: ${(buf.length/1048576).toFixed(1)}MB → br ${(br.length/1048576).toFixed(1)}MB / gz ${(gz.length/1048576).toFixed(1)}MB  (${((Date.now()-t0)/1000).toFixed(1)}s)`);
}
