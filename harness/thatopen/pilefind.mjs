import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); const W=1200,H=640; await p.setViewport({width:W,height:H});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  const tx=cx-R*0.08, ty=cy-R*0.05, tz=mx.z-(mx.z-mn.z)*0.12;
  V.camera.position.set(tx-R*0.01, ty-R*0.02, tz+R*0.05); V.controls.target.set(tx,ty,tz);
  V.camera.near=R/15000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,1500));
const cvs="#cvwrap canvas";
let found=null;
for(const [x,y] of [[600,380],[500,385],[650,385],[550,375],[700,388],[450,383]]){
  const h=await p.evaluate(async(x,y,cvs)=>{ const V=window.__b,m=V.model;
    try{ const hit=await m.raycast({camera:V.camera,mouse:{x,y},dom:document.querySelector(cvs)});
      if(hit&&hit.localId!=null){ const boxes=await m.getBoxes([hit.localId]); const bb=boxes&&boxes[0];
        return {localId:hit.localId, min:bb?[bb.min.x,bb.min.y,bb.min.z]:null, max:bb?[bb.max.x,bb.max.y,bb.max.z]:null}; } }catch(e){ return {err:String(e)}; }
    return null; }, x, y, cvs);
  if(h&&h.localId!=null){ found=h; break; }
}
if(found){
  await p.evaluate((f)=>{ const V=window.__b; const cx=(f.min[0]+f.max[0])/2,cy=(f.min[1]+f.max[1])/2,cz=(f.min[2]+f.max[2])/2;
    const R=Math.hypot(f.max[0]-f.min[0],f.max[1]-f.min[1],f.max[2]-f.min[2]);
    V.camera.position.set(cx+R*0.8,cy+R*0.2,cz+R*1.4); V.controls.target.set(cx,cy,cz);
    V.camera.near=R/2000;V.camera.far=R*200;V.camera.updateProjectionMatrix();V.controls.update(); },found);
  await new Promise(r=>setTimeout(r,1500));
}
fs.writeFileSync("/tmp/pilefind.png", await p.screenshot());
console.log(JSON.stringify(found));
await b.close();
