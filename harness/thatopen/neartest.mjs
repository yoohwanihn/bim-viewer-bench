import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
async function s(){ return await p.evaluate(()=>{ const V=window.__b; return {dist:+V.camera.position.distanceTo(V.controls.target).toFixed(3), near:+V.camera.near.toFixed(3)}; }); }
// 계속 강하게 줌인
await p.mouse.move(500,300);
const rows=[];
for(let i=0;i<60;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,15)); if(i%12===11){ const st=await s(); rows.push(st); } }
for(const r of rows) console.log("dist="+r.dist+"  near="+r.near+"  "+(r.near>=r.dist?"★CLIP(near≥dist → 지오메트리 잘림)":""));
await b.close();
