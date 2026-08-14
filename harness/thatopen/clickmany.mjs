import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); const W=1200,H=800; await p.setViewport({width:W,height:H});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
// 그라우팅 영역 근접 (#35 유사: 크레스트 하류 아래에서)
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  const tx=cx-R*0.06, ty=cy-R*0.12, tz=mx.z-(mx.z-mn.z)*0.10;
  V.camera.position.set(tx-R*0.02, ty+R*0.02, tz+R*0.06); V.controls.target.set(tx,ty,tz);
  V.camera.near=R/20000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,1500));
fs.writeFileSync("/tmp/clickview.png", await p.screenshot());
const seen=new Set(); const out=[];
for(let gx=200; gx<=1000; gx+=100){ for(let gy=250; gy<=650; gy+=100){
  await p.mouse.click(gx,gy); await new Promise(r=>setTimeout(r,350));
  const nm=await p.evaluate(()=>document.getElementById('selName')?.textContent||"");
  if(nm && nm!=="속성"){ const key=nm.replace(/^일반 모델 : /,"").split(":")[0].trim(); if(!seen.has(key)){ seen.add(key); out.push([gx,gy,key]); } }
}}
console.log(JSON.stringify(out,null,1));
await b.close();
