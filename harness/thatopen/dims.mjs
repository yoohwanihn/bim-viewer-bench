import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:90000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:150000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const info=await p.evaluate(()=>{ const V=window.__b; const bx=V.box;
  const mdim=[bx.max.x-bx.min.x, bx.max.y-bx.min.y, bx.max.z-bx.min.z];
  const mmin=[bx.min.x,bx.min.y,bx.min.z], mmax=[bx.max.x,bx.max.y,bx.max.z];
  let scene=V.model.object; while(scene.parent) scene=scene.parent;
  let edim=null,emin=null,emax=null;
  scene.traverse(o=>{ if(o.isLineSegments){ o.geometry.computeBoundingBox(); const bb=o.geometry.boundingBox;
    edim=[bb.max.x-bb.min.x, bb.max.y-bb.min.y, bb.max.z-bb.min.z];
    emin=[bb.min.x+o.position.x,bb.min.y+o.position.y,bb.min.z+o.position.z];
    emax=[bb.max.x+o.position.x,bb.max.y+o.position.y,bb.max.z+o.position.z]; } });
  return { modelDim:mdim.map(v=>+v.toFixed(1)), edgeDim:edim&&edim.map(v=>+v.toFixed(1)),
           modelMin:mmin.map(v=>+v.toFixed(1)), modelMax:mmax.map(v=>+v.toFixed(1)),
           edgeMinWorld:emin&&emin.map(v=>+v.toFixed(1)), edgeMaxWorld:emax&&emax.map(v=>+v.toFixed(1)) };
});
console.log(JSON.stringify(info,null,1));
await b.close();
