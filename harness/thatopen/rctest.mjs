import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
const r=await p.evaluate(async()=>{ const V=window.__b, m=V.model;
  // 1) fragments async raycast 속도
  const rect={left:0,top:0}; const mouse={x:500,y:300};
  let t0=performance.now(); let hit=null;
  try{ hit=await m.raycast({camera:V.camera,mouse,dom:document.querySelector('#cvwrap canvas')}); }catch(e){}
  const asyncMs=performance.now()-t0;
  return { fragAsyncMs:+asyncMs.toFixed(1), hitLocalId:hit&&hit.localId, hasPoint:!!(hit&&(hit.point||hit.position||hit.coordinates)),
           hitKeys: hit?Object.keys(hit):null };
});
console.log(JSON.stringify(r));
await b.close();
