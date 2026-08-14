import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
async function s(){ return await p.evaluate(()=>{ const V=window.__b; return {dist:V.camera.position.distanceTo(V.controls.target), near:V.camera.near, far:V.camera.far, tgt:V.controls.target.toArray()}; }); }
async function pan(px){ await p.mouse.move(500,300); await p.mouse.down({button:'right'}); await p.mouse.move(500+px,300,{steps:6}); await p.mouse.up({button:'right'}); }
async function zoom(n){ await p.mouse.move(500,300); for(let i=0;i<n;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,20)); } }
for(let i=0;i<4;i++){ await pan(80); await zoom(8); await new Promise(r=>setTimeout(r,60)); }
const end=await s();
// 이 상태에서 줌 1노치 이동량, 팬 1회 이동량
const zb=await s(); await zoom(1); const za=await s(); const zoomMove=zb.dist-za.dist;
const pb=await s(); await pan(80); const pa=await s(); const panMove=Math.hypot(pa.tgt[0]-pb.tgt[0],pa.tgt[1]-pb.tgt[1],pa.tgt[2]-pb.tgt[2]);
console.log("팬+줌8x4 후: 거리="+end.dist.toFixed(3)+" near="+end.near.toFixed(3)+" far="+end.far.toFixed(0));
console.log("→ 줌1노치 이동:"+zoomMove.toFixed(4)+"m,  팬1회 target이동:"+panMove.toFixed(4)+"m");
console.log("near > dist ? "+(end.near>end.dist? "★near가 거리보다 큼→클리핑!":"정상"));
await b.close();
