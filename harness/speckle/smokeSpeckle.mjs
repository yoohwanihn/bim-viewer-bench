// Speckle 웹뷰어 클라이언트 로드(TTI) 헤드리스 측정
// 사용: node smokeSpeckle.mjs <modelId> <name>
// TTI 정의: 네비게이션 시작 → 데이터 요청(/objects, getObjects)이 2초간 idle 될 때까지 + 캔버스 렌더 확인
import puppeteer from "puppeteer";

const HOST = process.env.SPK_HOST || "http://22.0.0.109:8081";
const PROJ = "5afef659a1";
const modelId = process.argv[2];
const name = process.argv[3] || modelId;
if (!modelId) { console.error("modelId 필요"); process.exit(1); }

const b = await puppeteer.launch({ headless: "new", args:[
  "--no-sandbox","--disable-setuid-sandbox","--use-gl=angle","--use-angle=swiftshader",
  "--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--disable-dev-shm-usage",
  "--js-flags=--max-old-space-size=4096"]});
const pg = await b.newPage();
await pg.setViewport({width:1280,height:800});

let inflight = 0, lastActivity = Date.now(), bytes = 0, dataReqs = 0, firstData = 0;
const isData = (u)=> u.includes("/objects/") || u.includes("getobjects") || u.includes("/api/getobjects") || u.includes("/graphql");
pg.on("request", req => { if (isData(req.url())) { inflight++; if(!firstData) firstData=Date.now(); } });
pg.on("requestfailed", req => { if (isData(req.url())) { inflight=Math.max(0,inflight-1); lastActivity=Date.now(); } });
pg.on("response", async resp => {
  const u = resp.url();
  if (isData(u)) {
    inflight = Math.max(0, inflight-1); lastActivity = Date.now(); dataReqs++;
    try { const l = resp.headers()["content-length"]; if (l) bytes += parseInt(l); } catch {}
  }
});
const errs=[]; pg.on("pageerror",e=>errs.push(e.message.slice(0,120)));
let crashed=false; pg.on("error",e=>{crashed=true;errs.push("CRASH:"+e.message.slice(0,100));});

const t0 = Date.now();
try { await pg.goto(`${HOST}/projects/${PROJ}/models/${modelId}`, {waitUntil:"domcontentloaded", timeout:60000}); }
catch(e){ errs.push("GOTO:"+e.message.slice(0,80)); }

// 데이터 요청이 시작되고, 이후 2.5초간 idle 되면 로드 완료로 간주 (최대 180초)
const IDLE=2500, MAX=180000;
let ttiMs = 0;
while (Date.now()-t0 < MAX) {
  await new Promise(r=>setTimeout(r,250));
  if (crashed) break;
  if (firstData && inflight===0 && (Date.now()-lastActivity)>IDLE) { ttiMs = lastActivity - t0; break; }
}
if (!ttiMs && firstData) ttiMs = Date.now()-t0; // 타임아웃

// 캔버스 렌더 여부(비어있지 않은지) 간단 확인
let canvasPainted=false;
try {
  canvasPainted = await pg.evaluate(()=>{ const c=document.querySelector("canvas"); return !!c && c.width>0 && c.height>0; });
} catch {}
let heap=0; try { heap = Math.round((await pg.metrics()).JSHeapUsedSize/1048576); } catch {}

console.log(JSON.stringify({
  model:name, modelId,
  tti_s: +(ttiMs/1000).toFixed(1),
  firstData_s: firstData? +((firstData-t0)/1000).toFixed(1):null,
  dataReqs, bytes_MB:+(bytes/1048576).toFixed(1),
  canvasPainted, heap_MB:heap, crashed, errors: errs.slice(0,3)
}, null, 0));
await b.close();
