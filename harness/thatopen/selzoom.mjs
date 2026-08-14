import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); const W=1000,H=800; await p.setViewport({width:W,height:H});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
// 선택 요소(38127) 박스 얻어 그 모서리를 극단 확대
const eb=await p.evaluate(async()=>{ const m=window.__b.model; const boxes=await m.getBoxes([38127]);
  const bb=boxes[0]; return {min:[bb.min.x,bb.min.y,bb.min.z],max:[bb.max.x,bb.max.y,bb.max.z]}; });
await p.evaluate((eb)=>{ const V=window.__b;
  const cx=(eb.min[0]+eb.max[0])/2, cy=(eb.min[1]+eb.max[1])/2, cz=(eb.min[2]+eb.max[2])/2;
  const R=Math.hypot(eb.max[0]-eb.min[0],eb.max[1]-eb.min[1],eb.max[2]-eb.min[2]);
  // 한쪽 모서리(min-x쪽 상단)로 근접
  const tx=eb.min[0], ty=eb.max[1], tz=cz;
  V.camera.position.set(tx-R*0.15, ty+R*0.12, tz+R*0.25); V.controls.target.set(tx,ty,tz);
  V.camera.near=R/20000;V.camera.far=R*50;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update();
},eb);
await new Promise(r=>setTimeout(r,1500));
// 화면 중앙 클릭해 선택
await p.mouse.click(W/2,H/2); await new Promise(r=>setTimeout(r,1500));
fs.writeFileSync("/tmp/selzoom.png", await p.screenshot());
console.log("eb",JSON.stringify(eb));
await b.close();
