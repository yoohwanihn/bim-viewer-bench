import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,120)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const pos=()=>p.evaluate(()=>window.__b.camera.position.toArray());
const dist=()=>p.evaluate(()=>window.__b.camera.position.distanceTo(window.__b.controls.target));
await p.mouse.move(500,300);
// 강하게 60회 줌인 → 최근접 진입
for(let i=0;i<60;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,10)); } await new Promise(r=>setTimeout(r,400));
const d1=await dist(); const pA=await pos();
// 그 상태에서 10회 더 줌인 → 카메라가 계속 움직여야(무한줌)
for(let i=0;i<10;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,15)); } await new Promise(r=>setTimeout(r,400));
const pB=await pos(); const d2=await dist();
const camMove=Math.hypot(pB[0]-pA[0],pB[1]-pA[1],pB[2]-pA[2]);
console.log("60회 줌 후 거리="+d1.toFixed(3)+"  (min 도달)");
console.log("추가 10회 줌 → 카메라 이동="+camMove.toFixed(3)+"m  (0아니면 무한줌 동작·안멈춤!)");
console.log("errors:", errs.length?errs:"none");
await b.close();
