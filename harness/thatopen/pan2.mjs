import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const cp=()=>p.evaluate(()=>window.__b.camera.position.toArray());
const dist=()=>p.evaluate(()=>window.__b.camera.position.distanceTo(window.__b.controls.target));
async function pan(px){ await p.mouse.move(500,300); await p.mouse.down({button:'right'}); await p.mouse.move(500+px,300,{steps:6}); await p.mouse.up({button:'right'}); }
// 여러 줌 레벨에서 팬 100px당 화면 일관성(카메라이동/거리 비율이 일정하면 화면일관)
async function test(zoomN){ if(zoomN){ await p.mouse.move(500,300); for(let i=0;i<zoomN;i++){await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,8));} await new Promise(r=>setTimeout(r,400)); }
  const d=await dist(); const a=await cp(); await pan(100); await new Promise(r=>setTimeout(r,150)); const b=await cp();
  const mv=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]); return {d:+d.toFixed(1), mv:+mv.toFixed(1), ratio:+(mv/Math.max(d,30.4)).toFixed(3)}; }
console.log("fit:", JSON.stringify(await test(0)));
console.log("중간줌:", JSON.stringify(await test(15)));
console.log("깊은줌:", JSON.stringify(await test(40)));
console.log("무한줌:", JSON.stringify(await test(30)));
await b.close();
