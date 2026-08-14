import puppeteer from "puppeteer"; import fs from "fs";
const out=process.argv[2]||"/tmp/sel.png";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); const W=1000,H=800; await p.setViewport({width:W,height:H});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
// 댐 면에 근접(패널 하나가 화면 중앙에 크게)
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  V.camera.position.set(cx-R*0.02, cy+R*0.10, cz+R*0.12); V.controls.target.set(cx,cy,cz);
  V.camera.near=R/8000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,1800));
await p.mouse.click(W/2, H/2);   // 중앙 패널 선택
await new Promise(r=>setTimeout(r,2000));
fs.writeFileSync(out, await p.screenshot());
const st=await p.evaluate(()=>document.getElementById("status").textContent);
console.log("status:",st);
await b.close();
