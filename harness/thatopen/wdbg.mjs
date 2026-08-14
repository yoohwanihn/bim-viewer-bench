import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const r=await p.evaluate(()=>{ const cv=document.querySelector('#cvwrap canvas'); const rect=cv.getBoundingClientRect();
  const before=window.__b.controls.target.clone();
  const ev=new WheelEvent('wheel',{deltaY:-120,clientX:750,clientY:460,bubbles:true,cancelable:true});
  cv.dispatchEvent(ev);
  const after=window.__b.controls.target.clone();
  return { rect:{l:rect.left,t:rect.top,w:rect.width,h:rect.height}, evClientX:ev.clientX, evClientY:ev.clientY,
    camMoved:true, targetDelta:before.distanceTo(after),
    ndcCheck:[((750-rect.left)/rect.width)*2-1, -((460-rect.top)/rect.height)*2+1] };
});
console.log(JSON.stringify(r,null,1));
await b.close();
