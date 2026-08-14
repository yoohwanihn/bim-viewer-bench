// Speckle 웹뷰어 정식 렌더 TTI 측정
// 신호: 로딩 진행 퍼센트(UI 텍스트)가 나타났다가 사라지는 순간 = 로드 완료
// 사용: node smokeSpeckle.mjs <modelId> <name>
import puppeteer from "puppeteer";
const HOST = process.env.SPK_HOST || "http://22.0.0.109:8081";
const PROJ = "5afef659a1";
const modelId = process.argv[2], name = process.argv[3] || modelId;
if (!modelId) { console.error("modelId 필요"); process.exit(1); }

const b = await puppeteer.launch({ headless:"new", executablePath:"/usr/bin/google-chrome", args:[
  "--no-sandbox","--disable-setuid-sandbox","--use-gl=angle","--use-angle=swiftshader",
  "--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--disable-dev-shm-usage",
  "--js-flags=--max-old-space-size=4096"]});
const pg = await b.newPage();
await pg.setViewport({width:1280,height:800});
const errs=[]; pg.on("pageerror",e=>errs.push(e.message.slice(0,100)));
let crashed=false; pg.on("error",e=>{crashed=true;errs.push("CRASH");});

const t0 = Date.now();
try { await pg.goto(`${HOST}/projects/${PROJ}/models/${modelId}`,{waitUntil:"domcontentloaded",timeout:60000}); }
catch(e){ errs.push("GOTO:"+e.message.slice(0,60)); }

const MAX=240000;
let sawPct=false, appearMs=0, lastPctMs=0, maxPct=0, nullStreak=0, ttiMs=0;
while (Date.now()-t0 < MAX) {
  await new Promise(r=>setTimeout(r,250));
  if (crashed) break;
  const pct = await pg.evaluate(()=>{
    const m = document.body.innerText.match(/(\d{1,3})\s*%/);
    return m ? parseInt(m[1]) : null;
  }).catch(()=>null);
  const now = Date.now();
  if (pct!==null) {
    if (!sawPct){ sawPct=true; appearMs=now-t0; }
    lastPctMs=now-t0; maxPct=Math.max(maxPct,pct); nullStreak=0;
  } else if (sawPct) {
    nullStreak++;
    if (nullStreak>=3) { ttiMs=lastPctMs; break; }   // 퍼센트 사라진 뒤 0.75s 확정 → 로드완료
  }
}
if (sawPct && !ttiMs) ttiMs=lastPctMs;

// 렌더 확인용 스크린샷 후 비배경 픽셀 비율
let painted=null;
try {
  const buf = await pg.screenshot({type:"png"});
  painted = buf.length; // 바이트(대략 씬 복잡도 지표)
} catch {}
let heap=0; try { heap=Math.round((await pg.metrics()).JSHeapUsedSize/1048576); } catch {}

console.log(JSON.stringify({
  model:name, tti_s:+(ttiMs/1000).toFixed(1),
  pctAppear_s:+(appearMs/1000).toFixed(1), maxPctSeen:maxPct,
  heap_MB:heap, shotBytes:painted, sawPct, crashed, errors:errs.slice(0,2)
}));
await b.close();
