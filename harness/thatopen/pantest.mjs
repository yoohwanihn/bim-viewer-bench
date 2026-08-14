import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
async function state(){ return await p.evaluate(()=>{ const V=window.__b; return {dist:V.camera.position.distanceTo(V.controls.target), tgt:V.controls.target.toArray()}; }); }
async function pan(){ // 우클릭 드래그
  await p.mouse.move(500,300); await p.mouse.down({button:'right'}); await p.mouse.move(600,300,{steps:6}); await p.mouse.up({button:'right'}); }
async function zoom(n){ await p.mouse.move(500,300); for(let i=0;i<n;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,25)); } }
const s0=await state();
for(let i=0;i<4;i++){ await pan(); await zoom(3); await new Promise(r=>setTimeout(r,80)); }
const s1=await state();
// 이 상태에서 팬 한번 → target 이동량(팬 효과)
const a=await state(); await pan(); const c=await state();
const panMove=Math.hypot(c.tgt[0]-a.tgt[0],c.tgt[1]-a.tgt[1],c.tgt[2]-a.tgt[2]);
console.log("초기거리:"+s0.dist.toFixed(1)+"  팬+줌4회후 거리:"+s1.dist.toFixed(3));
console.log("최종 상태에서 팬1회 → target이동:"+panMove.toFixed(4)+"m  (거의0이면 팬 죽음)");
console.log("초기 대비 거리비:", (s1.dist/s0.dist).toFixed(5));
await b.close();
