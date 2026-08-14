// 정적 자산 사전 압축: .fragx/.frag/.js/.html 등을 brotli(q11)·gzip(q9)로 미리 압축해 둠.
//  → 서버는 압축 없이 스트리밍만(CPU 0), 최고 압축률로 전송량 최소화.
// 사용: node precompress.mjs [--force]
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const ROOT = path.resolve("web");
const TARGET = new Set([".fragx",".frag",".js",".mjs",".html",".json",".wasm",".xkt"]);
const MIN_SIZE = 4096;                     // 4KB 미만은 이득 없음
const force = process.argv.includes("--force");

function* walk(dir){
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
    const fp = path.join(dir, e.name);
    if(e.isDirectory()){ yield* walk(fp); }
    else if(e.isFile() && !/\.(br|gz)$/.test(e.name)) yield fp;
  }
}
const fmt=(n)=>(n/1048576).toFixed(1)+"MB";
let totalRaw=0, totalBr=0, done=0, skipped=0;

for(const fp of walk(ROOT)){
  const ext = path.extname(fp);
  if(!TARGET.has(ext)) continue;
  const st = fs.statSync(fp);
  if(st.size < MIN_SIZE) continue;
  const brPath = fp+".br", gzPath = fp+".gz";
  // 이미 최신 압축본이 있으면 건너뜀
  const fresh = (p)=>{ try{ return fs.statSync(p).mtimeMs >= st.mtimeMs; }catch{ return false; } };
  if(!force && fresh(brPath) && fresh(gzPath)){ skipped++; totalRaw+=st.size; totalBr+=fs.statSync(brPath).size; continue; }

  const buf = fs.readFileSync(fp);
  const br = zlib.brotliCompressSync(buf, { params:{
    [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
    [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } });
  const gz = zlib.gzipSync(buf, { level: 9 });
  fs.writeFileSync(brPath, br); fs.writeFileSync(gzPath, gz);
  // mtime을 원본 이후로 맞춰 서버의 신선도 판정 통과
  const now = new Date();
  fs.utimesSync(brPath, now, now); fs.utimesSync(gzPath, now, now);
  totalRaw+=st.size; totalBr+=br.length; done++;
  console.log(`  ${path.relative(ROOT,fp).padEnd(42)} ${fmt(st.size).padStart(8)} → br ${fmt(br.length).padStart(8)} (${Math.round(br.length/st.size*100)}%)`);
}
console.log(`\n압축 완료: ${done}개 생성, ${skipped}개 최신(건너뜀)`);
if(totalRaw) console.log(`총 ${fmt(totalRaw)} → ${fmt(totalBr)} (${Math.round(totalBr/totalRaw*100)}%)`);
