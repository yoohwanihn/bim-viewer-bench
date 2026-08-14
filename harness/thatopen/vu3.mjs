import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1300,height:820});
await p.goto("http://localhost:8090/viewerBplus.html?model=운문댐-보조여수로",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
// #23처럼 슈트 위에서 게이트 구조물을 내려다보는 각도 (chute 아래→구조물 위로)
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  const tx=mx.x-(mx.x-mn.x)*0.15, ty=(mn.y+mx.y)/2+R*0.02, tz=(mn.z+mx.z)/2;
  V.camera.position.set(tx-R*0.10, ty+R*0.10, tz-R*0.02); V.controls.target.set(tx,ty-R*0.05,tz);
  V.camera.near=R/8000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,2500));
fs.writeFileSync("/tmp/vu3.png", await p.screenshot());
console.log("ok");
await b.close();
