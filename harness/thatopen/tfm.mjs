import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
const info=await p.evaluate(()=>{ const V=window.__b; const o=V.model.object;
  o.updateWorldMatrix(true,false);
  const out={ objPos:[o.position.x,o.position.y,o.position.z].map(v=>+v.toFixed(3)),
    objMatrix:o.matrixWorld.elements.map(v=>+v.toFixed(3)),
    boxCenter:[(V.box.min.x+V.box.max.x)/2,(V.box.min.y+V.box.max.y)/2,(V.box.min.z+V.box.max.z)/2].map(v=>+v.toFixed(3)) };
  // fragments 좌표 관련 속성 탐색
  const m=V.model; out.modelKeys=Object.keys(m).filter(k=>/coord|offset|transform|matrix|global|civil|origin|box|center/i.test(k));
  try{ if(m.getCoordinationMatrix) out.coordFn=Array.from(m.getCoordinationMatrix()).map(v=>+v.toFixed(3)); }catch(e){}
  if(m.coordinationMatrix) out.coordProp=Array.from(m.coordinationMatrix).map(v=>+v.toFixed(3));
  return out;
});
console.log(JSON.stringify(info,null,1));
await b.close();
