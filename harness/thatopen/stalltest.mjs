import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,100)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
async function d(){ return await p.evaluate(()=>window.__b.camera.position.distanceTo(window.__b.controls.target)); }
await p.mouse.move(500,300);
const dists=[await d()];
for(let i=0;i<40;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,25)); if(i%8===7)dists.push(await d()); }
// 각 구간 이동 확인
const moves=[]; for(let i=1;i<dists.length;i++)moves.push((dists[i-1]-dists[i]).toFixed(3));
console.log("거리 추이:", dists.map(x=>x.toFixed(2)).join(" → "));
console.log("8회씩 이동량:", moves.join(", ")+" (0으로 안 가면 멈춤없음)");
// 아주 근접 상태에서 5회 더
const dA=await d(); for(let i=0;i<5;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,25)); } const dB=await d();
console.log("최근접 상태 5회 추가 이동:", (dA-dB).toFixed(4)+"m");
console.log("errors:", errs.length?errs:"none");
await b.close();
