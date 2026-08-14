import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1120,height:840});
await p.goto("http://localhost:8090/viewerBplus.html?model=운문댐-보조여수로",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
// #29: 넓은쪽에서 낮게, 슈트 바닥 격자를 비스듬히 (z축 반대편에서)
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  const tx=mx.x-(mx.x-mn.x)*0.32, ty=cy-R*0.02, tz=cz;
  V.camera.position.set(tx-R*0.05, ty+R*0.05, tz+R*0.16); V.controls.target.set(tx,ty,tz);
  V.camera.near=R/8000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,2500));
fs.writeFileSync("/tmp/vf3.png", await p.screenshot());
console.log("ok");
await b.close();
