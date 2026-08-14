import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1120,height:840});
await p.goto("http://localhost:8090/viewerBplus.html?model=운문댐-보조여수로",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
// 슈트 넓은쪽에서 게이트 구조물 쪽을 바라보며 약간 위 (#29 유사)
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  // 구조물이 x-max쪽. x-min(넓은 슈트)에서 x-max(게이트) 바라봄
  const tx=cx+ (mx.x-cx)*0.35, ty=cy+R*0.02, tz=cz;
  V.camera.position.set(mn.x-R*0.02, cy+R*0.18, cz+R*0.10); V.controls.target.set(tx,ty,tz);
  V.camera.near=R/6000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,2500));
fs.writeFileSync("/tmp/vf.png", await p.screenshot());
console.log("ok");
await b.close();
