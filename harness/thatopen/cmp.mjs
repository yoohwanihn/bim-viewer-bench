import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const W=1100,H=760;
// 1) ThatOpen+
const p1=await b.newPage(); await p1.setViewport({width:W,height:H});
await p1.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:90000});
await p1.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:150000}).catch(()=>{});
await new Promise(r=>setTimeout(r,2500));
const cam=await p1.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2;
  const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  const eye=[cx - R*0.42, cy + R*0.40, cz + R*0.42];
  V.camera.position.set(eye[0],eye[1],eye[2]); V.controls.target.set(cx,cy,cz);
  V.camera.near=R/3000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update();
  return {eye,look:[cx,cy,cz]};
});
await new Promise(r=>setTimeout(r,1500));
fs.writeFileSync("/tmp/cmp_to.png", await p1.screenshot());
// 2) xeokit+
const p2=await b.newPage(); await p2.setViewport({width:W,height:H});
await p2.goto("http://localhost:8092/viewerXplus.html?model=용담본댐",{waitUntil:"load",timeout:90000});
await p2.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:150000}).catch(()=>{});
await new Promise(r=>setTimeout(r,2500));
await p2.evaluate((cam)=>{ const v=window.__v; v.camera.eye=cam.eye; v.camera.look=cam.look; v.camera.up=[0,1,0]; }, cam);
await new Promise(r=>setTimeout(r,1500));
fs.writeFileSync("/tmp/cmp_xeo.png", await p2.screenshot());
console.log("cam", JSON.stringify(cam));
await b.close();
