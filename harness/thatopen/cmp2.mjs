import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const W=1100,H=760;
// 줌인: 댐 면 중앙을 가깝게
const DIR=[-0.42,0.40,0.42], K=0.30;  // K작을수록 가까움
// ThatOpen+
const p1=await b.newPage(); await p1.setViewport({width:W,height:H});
await p1.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:90000});
await p1.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:150000}).catch(()=>{});
await new Promise(r=>setTimeout(r,2500));
await p1.evaluate((DIR,K)=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  const L=Math.hypot(...DIR),u=DIR.map(d=>d/L);
  V.camera.position.set(cx+u[0]*R*K,cy+u[1]*R*K,cz+u[2]*R*K); V.controls.target.set(cx,cy,cz);
  V.camera.near=R/5000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update();
},DIR,K);
await new Promise(r=>setTimeout(r,2000));
fs.writeFileSync("/tmp/z_to.png", await p1.screenshot());
// xeokit
const p2=await b.newPage(); await p2.setViewport({width:W,height:H});
await p2.goto("http://localhost:8092/viewerXplus.html?model=용담본댐",{waitUntil:"load",timeout:90000});
await p2.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:150000}).catch(()=>{});
await new Promise(r=>setTimeout(r,2500));
await p2.evaluate((DIR,K)=>{ const v=window.__v; const a=v.scene.getAABB(v.scene.visibleObjectIds);
  const cx=(a[0]+a[3])/2,cy=(a[1]+a[4])/2,cz=(a[2]+a[5])/2; const R=Math.hypot(a[3]-a[0],a[4]-a[1],a[5]-a[2]);
  const L=Math.hypot(...DIR),u=DIR.map(d=>d/L);
  v.camera.eye=[cx+u[0]*R*K,cy+u[1]*R*K,cz+u[2]*R*K]; v.camera.look=[cx,cy,cz]; v.camera.up=[0,1,0];
},DIR,K);
await new Promise(r=>setTimeout(r,1600));
fs.writeFileSync("/tmp/z_xeo.png", await p2.screenshot());
console.log("done");
await b.close();
