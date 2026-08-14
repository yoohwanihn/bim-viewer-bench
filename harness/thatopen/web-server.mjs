import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import crypto from "node:crypto";
const ROOT = path.resolve("web"); const PORT = 8090;
const MIME = {".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".frag":"application/octet-stream",".fragx":"application/octet-stream",".xkt":"application/octet-stream",".wasm":"application/wasm",".json":"application/json"};
// 압축 대상 확장자 (대용량·압축 이득 큼). 압축 결과는 캐시해 재요청 시 CPU 절약.
const COMPRESSIBLE = new Set([".fragx",".frag",".js",".mjs",".html",".json",".wasm",".xkt",".ifc"]);
// 불변 자산(내용이 바뀌면 파일명/데이터가 바뀜) → 장기 캐시 허용. 그 외(HTML/JS 번들)는 재검증.
const IMMUTABLE = new Set([".fragx",".frag",".xkt",".ifc",".wasm"]);
const CACHE_MAX = 24;                    // 압축 캐시 상한(LRU) — 메모리 무한 증가 방지
const BUFFER_MAX = 256*1024*1024;        // 이보다 크면 버퍼링 금지 → 스트리밍 압축(2GB IFC 대응)
const cache = new Map();  // key: fp|enc|mtime → Buffer (Map 삽입순 = LRU)

function pickEnc(req){ const ae = (req.headers["accept-encoding"]||""); if(/\bbr\b/.test(ae)) return "br"; if(/\bgzip\b/.test(ae)) return "gzip"; return null; }
function compress(buf, enc){
  if(enc==="br") return zlib.brotliCompressSync(buf, { params:{ [zlib.constants.BROTLI_PARAM_QUALITY]:5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]:buf.length } });
  return zlib.gzipSync(buf, { level:6 });
}
function cacheGet(key){ const v=cache.get(key); if(v!==undefined){ cache.delete(key); cache.set(key,v); } return v; }   // LRU 승격
function cacheSet(key,val){ cache.set(key,val); while(cache.size>CACHE_MAX) cache.delete(cache.keys().next().value); }
// A4: 빌드 타임에 만들어 둔 사전 압축 파일(.br/.gz)이 있으면 그대로 서빙(서버 CPU 0 + 최고 압축률)
function precompressed(fp, enc){
  const ext = enc==="br" ? ".br" : ".gz";
  const cand = fp+ext;
  try{ const st=fs.statSync(cand); const src=fs.statSync(fp);
       if(st.mtimeMs >= src.mtimeMs) return {path:cand, size:st.size};   // 원본보다 최신일 때만 유효
  }catch{}
  return null;
}
function serve(res, fp, req, extraHeaders={}){
  const ext = path.extname(fp);
  const st = fs.statSync(fp);
  res.setHeader("Content-Type", MIME[ext]||"application/octet-stream");
  // A1: 캐시 정책 — 불변 자산은 장기 캐시, 나머지는 ETag 재검증
  const etag = `W/"${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`;
  res.setHeader("ETag", etag);
  res.setHeader("Last-Modified", new Date(st.mtimeMs).toUTCString());
  res.setHeader("Cache-Control", IMMUTABLE.has(ext) ? "public, max-age=31536000, immutable" : "no-cache");
  for(const [k,v] of Object.entries(extraHeaders)) res.setHeader(k,v);
  // 조건부 요청 → 304 (재다운로드 방지)
  if(req.headers["if-none-match"]===etag){ res.writeHead(304); return res.end(); }
  // HEAD는 헤더만 필요 → 본문 스트림을 만들지 않는다.
  // (Node가 본문을 버려주긴 하지만 2GB 파일을 실제로 읽어 허브의 존재 확인이 타임아웃됨)
  if(req.method==="HEAD"){ res.setHeader("Content-Length", st.size); res.writeHead(200); return res.end(); }

  const enc = COMPRESSIBLE.has(ext) ? pickEnc(req) : null;
  if(!enc){ res.setHeader("Content-Length", st.size); return fs.createReadStream(fp).pipe(res); }
  res.setHeader("Content-Encoding", enc);
  res.setHeader("Vary","Accept-Encoding");
  // A3: 압축 전송 시 Content-Length는 압축 크기 → 클라이언트 진행률용 원본 크기 힌트 제공
  res.setHeader("X-Uncompressed-Length", st.size);
  res.setHeader("Access-Control-Expose-Headers", "X-Uncompressed-Length");
  // 1) 사전 압축 파일 우선(스트리밍 — 메모리 점유 없음)
  const pre = precompressed(fp, enc);
  if(pre){ res.setHeader("Content-Length", pre.size); return fs.createReadStream(pre.path).pipe(res); }
  // 2) 대용량은 통째 읽기 금지 → 스트리밍 압축.
  //    readFileSync는 2GiB를 넘기지 못하고(ERR_FS_FILE_TOO_LARGE), 캐시에 담으면 메모리도 폭증한다.
  //    Content-Length를 알 수 없으므로 chunked 전송(진행률은 X-Uncompressed-Length로 계산).
  if(st.size > BUFFER_MAX){
    const zs = enc==="br"
      ? zlib.createBrotliCompress({ params:{ [zlib.constants.BROTLI_PARAM_QUALITY]:4, [zlib.constants.BROTLI_PARAM_SIZE_HINT]:st.size } })
      : zlib.createGzip({ level:5 });
    return fs.createReadStream(fp).pipe(zs).pipe(res);
  }
  // 3) 그 외는 온더플라이 압축(LRU 캐시)
  const key = fp+"|"+enc+"|"+st.mtimeMs;
  let out = cacheGet(key);
  if(!out){ out = compress(fs.readFileSync(fp), enc); cacheSet(key, out); }
  res.setHeader("Content-Length", out.length);
  res.end(out);
}

http.createServer((req,res)=>{
 try{
  let p = decodeURIComponent(req.url.split("?")[0]); if(p==="/")p="/viewerBplus.html";
  // 원본 IFC 서빙(config A용): /model/<name>.ifc → ../../model
  if(p.startsWith("/model/")){
    const mf = path.resolve("../../model", p.slice("/model/".length));
    if(fs.existsSync(mf)){ return serve(res, mf, req); }
    res.writeHead(404); return res.end("no model");
  }
  const fp = path.join(ROOT,p);
  if(!fp.startsWith(ROOT)||!fs.existsSync(fp)){res.writeHead(404);return res.end("404");}
  serve(res, fp, req);
 }catch(e){
  // 한 요청의 실패(대용량 읽기 예외 등)가 서버 전체를 내리지 않도록 격리
  console.error("[req]", req.method, req.url, e.message);
  if(!res.headersSent) res.writeHead(500);
  res.end("500");
 }
}).listen(PORT,()=>console.log("http://localhost:"+PORT+"/viewerBplus.html?model=<name>"));
