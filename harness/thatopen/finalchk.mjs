import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,140)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const d=()=>p.evaluate(()=>window.__b.camera.position.distanceTo(window.__b.controls.target));
const T=()=>p.evaluate(()=>window.__b.controls.target.toArray());
const d0=await d();
// 줌인5회(충분히 대기해 이징 수렴)
await p.mouse.move(600,350); for(let i=0;i<5;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,120)); } await new Promise(r=>setTimeout(r,600));
const d1=await d();
// 회전
const rt0=await T(); await p.mouse.move(500,300); await p.mouse.down(); await p.mouse.move(560,340,{steps:5}); await p.mouse.up(); await new Promise(r=>setTimeout(r,300));
const d2=await d(); // 회전 후 거리 유지되어야
// 팬
const pt0=await T(); await p.mouse.down({button:'right'}); await p.mouse.move(580,300,{steps:5}); await p.mouse.up({button:'right'}); await new Promise(r=>setTimeout(r,300)); const pt1=await T();
// fitAll
await p.evaluate(()=>document.getElementById('btnFit').click()); await new Promise(r=>setTimeout(r,400)); const d3=await d();
console.log("줌: "+d0.toFixed(0)+"→"+d1.toFixed(1)+" (줌인 동작)");
console.log("회전 후 거리유지: "+d1.toFixed(1)+"→"+d2.toFixed(1));
console.log("팬 target이동: "+Math.hypot(pt1[0]-pt0[0],pt1[1]-pt0[1],pt1[2]-pt0[2]).toFixed(1)+"m");
console.log("fitAll 복귀거리: "+d3.toFixed(0));
console.log("errors:", errs.length?errs:"none");
await b.close();
