import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1300,height:820});
await p.goto("http://localhost:8090/viewerBplus.html?model=운문댐-보조여수로",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
// 게이트 구조물(원형 개구부)을 클릭픽으로 못찾으니, bbox 상단부를 target
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  // 구조물은 대략 한쪽 끝. x 최대쪽 상단으로 target 두고 근접
  const tx=mx.x-(mx.x-mn.x)*0.12, ty=(mn.y+mx.y)/2, tz=(mn.z+mx.z)/2;
  V.camera.position.set(tx-R*0.18, ty+R*0.12, tz+R*0.18); V.controls.target.set(tx,ty,tz);
  V.camera.near=R/8000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,2500));
fs.writeFileSync("/tmp/vu2.png", await p.screenshot());
console.log("ok");
await b.close();
