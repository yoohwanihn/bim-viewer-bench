// kac-merged-2gb 단일 모델 벤치 — 뷰어별 로드·TTI·전송량 측정
// 기존 벤치와 동일 환경(SwiftShader CPU 렌더)으로 맞춰 상대비교가 유효하도록 함.
import puppeteer from "puppeteer";
import fs from "node:fs";

const MODEL = process.argv[2] || "kac-merged-2gb";
const E = encodeURIComponent(MODEL);
const T = "http://localhost:8090", X = "http://localhost:8092";

const CONFIGS = [
  { key:"fragments", label:"ThatOpen Fragments", url:`${T}/viewerB.html?model=${E}`,      timeout:600000 },
  { key:"bplus",     label:"ThatOpen+",          url:`${T}/viewerBplus.html?model=${E}`,  timeout:600000 },
  { key:"xeokit",    label:"xeokit",             url:`${X}/viewerX.html?model=${E}`,      timeout:600000 },
  { key:"xeokitplus",label:"xeokit+",            url:`${X}/viewerXplus.html?model=${E}`,  timeout:600000 },
  { key:"webifc",    label:"ThatOpen web-ifc",   url:`${T}/viewerA.html?model=${E}`,      timeout:900000 },
];

const out = [];
for (const c of CONFIGS) {
  const b = await puppeteer.launch({ headless:"new", executablePath:"/usr/bin/google-chrome-stable", executablePath:"/usr/bin/google-chrome-stable",
    args:["--no-sandbox","--disable-setuid-sandbox","--use-gl=angle","--use-angle=swiftshader",
          "--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--disable-dev-shm-usage"] });
  const pg = await b.newPage();
  const errs = [];
  pg.on("console", m=>{ if(m.type()==="error") errs.push(m.text().slice(0,160)); });
  pg.on("pageerror", e=>errs.push("PAGEERROR: "+e.message.slice(0,160)));

  // 실제 전송 바이트(압축 후) 집계 — 표 ②용
  let wire = 0;
  pg.on("response", async r=>{
    try{ const h=r.headers(); if(h["content-length"]) wire += +h["content-length"]; }catch{}
  });

  const t0 = Date.now();
  let status = "(timeout)", ttiWall = null;
  try {
    await pg.goto(c.url, { waitUntil:"load", timeout:120000 });
    await pg.waitForFunction(
      ()=>/READY|ERROR|CRASH/.test(document.getElementById("status")?.textContent||""),
      { timeout:c.timeout });
    ttiWall = (Date.now()-t0)/1000;
    status = await pg.evaluate(()=>document.getElementById("status").textContent.slice(0,80));
  } catch(e) { status = "TIMEOUT/FAIL: "+e.message.slice(0,80); }

  // 뷰어가 자체 계측한 HUD 값이 있으면 함께 수집
  const hud = await pg.evaluate(()=>{
    const g=id=>document.getElementById(id)?.textContent||null;
    return { size:g("size"), download:g("download"), load:g("load"), tti:g("tti"),
             tris:g("tris")||g("tris2"), calls:g("calls"), heap:g("heap"), nobj:g("nobj") };
  }).catch(()=>({}));

  out.push({ viewer:c.label, key:c.key, status,
             ttiWallSec: ttiWall===null?null:+ttiWall.toFixed(2),
             wireMB:+(wire/1048576).toFixed(2), ...hud,
             errors:errs.slice(0,3) });
  console.log(JSON.stringify(out[out.length-1]));
  await b.close();
}
fs.writeFileSync(`../../results/bench-${MODEL}.json`, JSON.stringify(out,null,2));
console.log("\n저장: results/bench-"+MODEL+".json");
