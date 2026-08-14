import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:90000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:150000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const info=await p.evaluate(()=>{ const V=window.__b; const out=[]; let n=0;
  V.model.object.traverse(o=>{ if(o.isMesh && n<8){ n++;
    const m=Array.isArray(o.material)?o.material[0]:o.material;
    let r={ inst:!!o.isInstancedMesh, count:o.count||1,
      instColor:!!o.instanceColor, matColor:m&&m.color?m.color.getHexString():null,
      white:!!(m&&m.__white), matType:m&&m.type };
    try{ if(o.instanceColor&&o.instanceColor.array) r.instSample=Array.from(o.instanceColor.array.slice(0,3)).map(v=>+v.toFixed(2)); }catch(e){}
    out.push(r);
  }});
  return out;
});
console.log(JSON.stringify(info));
await b.close();
