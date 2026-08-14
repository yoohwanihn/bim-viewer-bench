import puppeteer from "puppeteer"; import fs from "fs";
const model=process.argv[2], mode=process.argv[3], out=process.argv[4];
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1200,height:720});
await p.goto("http://localhost:8090/viewerBplus.html?model="+encodeURIComponent(model),{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
await p.evaluate((mode)=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  if(mode==="grout"){ const tx=cx-R*0.06, ty=cy-R*0.12, tz=mx.z-(mx.z-mn.z)*0.10;
    V.camera.position.set(tx-R*0.02, ty+R*0.01, tz+R*0.05); V.controls.target.set(tx,ty,tz); V.camera.near=R/20000; }
  else { V.camera.position.set(cx-R*0.05, cy+R*0.34, cz+R*0.30); V.controls.target.set(cx,cy-R*0.02,cz); V.camera.near=R/5000; }
  V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update();
},mode);
await new Promise(r=>setTimeout(r,2500));
fs.writeFileSync(out, await p.screenshot());
console.log("ok "+out);
await b.close();
