import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:900,height:560});
await p.goto("http://localhost:8090/viewerBplus.html?model=충주댐-제1발전소",{waitUntil:"load",timeout:180000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max; const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  V.camera.position.set(cx+R*0.10,cy+R*0.08,cz+R*0.10); V.controls.target.set(cx,cy,cz); V.camera.near=R/8000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,1500));
async function fps(n){ return await p.evaluate((n)=>new Promise(res=>{ let c=0,t0=performance.now(); (function t(){ c++; if(c>=n)res(((performance.now()-t0)/n).toFixed(1)); else requestAnimationFrame(t); })(); }),n); }
const on=await fps(10);
await p.evaluate(()=>{ let s=window.__b.model.object; while(s.parent)s=s.parent; s.traverse(o=>{if(o.isLineSegments)o.visible=false;}); });
await new Promise(r=>setTimeout(r,400));
const off=await fps(10);
console.log("충주댐 밀집 줌인 — 프레임시간(ms): 엣지ON="+on+"  엣지OFF="+off);
await b.close();
