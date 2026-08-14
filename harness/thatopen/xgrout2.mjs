import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1200,height:700});
await p.goto("http://localhost:8092/viewerXplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
await p.evaluate(()=>{ const v=window.__v; const a=v.scene.getAABB(v.scene.visibleObjectIds);
  const cx=(a[0]+a[3])/2,cy=(a[1]+a[4])/2,cz=(a[2]+a[5])/2; const R=Math.hypot(a[3]-a[0],a[4]-a[1],a[5]-a[2]);
  // 그라우팅 근접: 하류 바닥 가까이
  const tx=cx-R*0.06, ty=cy-R*0.12, tz=a[5]-(a[5]-a[2])*0.10;
  v.camera.eye=[tx-R*0.02, ty+R*0.01, tz+R*0.05]; v.camera.look=[tx,ty,tz]; v.camera.up=[0,1,0];
});
await new Promise(r=>setTimeout(r,2000));
fs.writeFileSync("/tmp/xgrout2.png", await p.screenshot());
console.log("ok");
await b.close();
