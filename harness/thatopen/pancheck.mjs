import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,120)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const camPos=()=>p.evaluate(()=>window.__b.camera.position.toArray());
async function pan(px){ await p.mouse.move(500,300); await p.mouse.down({button:'right'}); await p.mouse.move(500+px,300,{steps:6}); await p.mouse.up({button:'right'}); }
// 1) 정상(fit) 상태에서 팬
const a0=await camPos(); await pan(100); await new Promise(r=>setTimeout(r,150)); const a1=await camPos();
console.log("정상 상태 팬(100px우) → 카메라 이동="+Math.hypot(a1[0]-a0[0],a1[1]-a0[1],a1[2]-a0[2]).toFixed(1)+"m");
// 2) 깊게 줌인(무한줌) 후 팬
await p.mouse.move(500,300); for(let i=0;i<70;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,8)); } await new Promise(r=>setTimeout(r,400));
const b0=await camPos(); await pan(100); await new Promise(r=>setTimeout(r,150)); const b1=await camPos();
console.log("깊은줌 후 팬(100px우) → 카메라 이동="+Math.hypot(b1[0]-b0[0],b1[1]-b0[1],b1[2]-b0[2]).toFixed(2)+"m  (0아니면 팬 살아있음!)");
console.log("errors:", errs.length?errs:"none");
await b.close();
