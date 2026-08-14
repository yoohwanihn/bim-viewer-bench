import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:90000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:150000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const info=await p.evaluate(()=>{ const V=window.__b; const out=[]; let n=0;
  V.model.object.traverse(o=>{ if(o.isMesh && o.material && (Array.isArray(o.material)?o.material[0]:o.material).type==='ShaderMaterial' && n<4){ n++;
    const ca=o.geometry?.attributes?.color; const m=Array.isArray(o.material)?o.material[0]:o.material;
    let r={ hasColor:!!ca };
    if(ca){ r.itemSize=ca.itemSize; r.normalized=ca.normalized; r.arrType=ca.array.constructor.name; r.len=ca.array.length;
      r.sample=Array.from(ca.array.slice(0,8)); }
    // 셰이더가 color attribute를 쓰는지
    r.usesColorAttr = /attribute\s+\w+\s+color|\bcolor\b/.test(m.vertexShader||"");
    r.vertexColors = m.vertexColors;
    out.push(r);
  }});
  return out;
});
console.log(JSON.stringify(info,null,1));
await b.close();
