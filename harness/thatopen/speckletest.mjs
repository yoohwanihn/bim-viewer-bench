import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,140)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
async function d(){ return await p.evaluate(()=>window.__b.camera.position.distanceTo(window.__b.controls.target)); }
// 1) 한 번 휠 → 여러 프레임에 걸쳐 이징되는지(즉시 아님)
await p.mouse.move(600,350);
const d0=await d(); await p.mouse.wheel({deltaY:-120});
const dImmediate=await d(); await new Promise(r=>setTimeout(r,400)); const dSettled=await d();
console.log("휠1회: 시작="+d0.toFixed(1)+" 직후="+dImmediate.toFixed(1)+" 0.4초후="+dSettled.toFixed(1)+"  (직후≈시작이고 이후 변하면 이징 동작)");
// 2) 반복 줌인 무정지
let arr=[await d()]; for(let i=0;i<50;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,12)); } await new Promise(r=>setTimeout(r,400)); arr.push(await d());
const dd=await d(); for(let i=0;i<5;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,12)); } await new Promise(r=>setTimeout(r,300)); const de=await d();
console.log("50회 줌인 후 거리="+arr[1].toFixed(3)+", 추가5회 이동="+(dd-de).toFixed(4)+"m (0아니면 무정지)");
// 3) 회전·팬 동작
const rb=await d(); await p.mouse.move(500,300); await p.mouse.down(); await p.mouse.move(560,340,{steps:5}); await p.mouse.up(); await new Promise(r=>setTimeout(r,200));
const t0=await p.evaluate(()=>window.__b.controls.target.toArray()); await p.mouse.move(500,300); await p.mouse.down({button:'right'}); await p.mouse.move(580,300,{steps:5}); await p.mouse.up({button:'right'}); await new Promise(r=>setTimeout(r,200)); const t1=await p.evaluate(()=>window.__b.controls.target.toArray());
console.log("팬 target이동:"+Math.hypot(t1[0]-t0[0],t1[1]-t0[1],t1[2]-t0[2]).toFixed(2)+"m (>0이면 팬 동작)");
console.log("errors:", errs.length?errs:"none");
await b.close();
