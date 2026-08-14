import puppeteer from "puppeteer"; import fs from "fs";
const model=process.argv[2]||"용담본댐";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1200,height:640});
await p.goto("http://localhost:8090/viewerBplus.html?model="+encodeURIComponent(model),{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
// 하류면을 아래에서 올려다보기 (크레스트 아래 파일 열)
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  V.camera.position.set(cx+R*0.05, cy-R*0.05, cz+R*0.30); V.controls.target.set(cx,cy-R*0.08,cz);
  V.camera.near=R/6000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,2500));
fs.writeFileSync("/tmp/piles.png", await p.screenshot());
console.log("ok "+model);
await b.close();
