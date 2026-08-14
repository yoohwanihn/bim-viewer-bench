import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
const info=await p.evaluate(async()=>{ const m=window.__b.model;
  const out=[];
  for(const id of [546039]){ try{ const boxes=await m.getBoxes([id]); const bb=boxes&&boxes[0];
    if(bb){ const d=[bb.max.x-bb.min.x,bb.max.y-bb.min.y,bb.max.z-bb.min.z].map(v=>+v.toFixed(2)); out.push({id,dims:d}); } }catch(e){out.push({id,err:String(e).slice(0,50)});} }
  return out;
});
console.log(JSON.stringify(info));
await b.close();
