import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
const info=await p.evaluate(()=>{ const m=V=window.__b.model; const cm=m._coordinatesManager; const out={};
  function dump(o,pre,depth){ if(!o||depth>2) return; for(const k of Object.keys(o)){ const v=o[k];
    if(typeof v==='number') out[pre+k]=+v.toFixed(3);
    else if(Array.isArray(v)&&v.length<=16&&typeof v[0]==='number') out[pre+k]=v.map(x=>+x.toFixed(3));
    else if(v&&v.isVector3) out[pre+k]=[v.x,v.y,v.z].map(x=>+x.toFixed(3));
    else if(v&&v.isMatrix4) out[pre+k]='M4:'+v.elements.slice(12,15).map(x=>+x.toFixed(3));
    else if(v&&typeof v==='object'&&depth<2) dump(v,pre+k+'.',depth+1);
  } }
  dump(cm,'cm.',0);
  // _bbox
  const bb=m._bbox; if(bb) dump(bb,'bb.',1);
  return out;
});
console.log(JSON.stringify(info,null,1));
await b.close();
