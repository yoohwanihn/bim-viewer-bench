import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1200,height:800});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담제1수력",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4500));
// 녹색(채도 높은) 메시 찾아 bbox
const info=await p.evaluate(()=>{ const V=window.__b; const THREE=window.__three||null;
  let scene=V.model.object; while(scene.parent) scene=scene.parent;
  const hsl={}; let best=null; const box=new (V.box.constructor)();
  V.model.object.traverse(o=>{ if(o.isMesh){ const m=Array.isArray(o.material)?o.material[0]:o.material;
    let col=m&&m.color; if(m&&m.uniforms&&m.uniforms.diffuse&&m.uniforms.diffuse.value&&m.uniforms.diffuse.value.isColor) col=m.uniforms.diffuse.value;
    if(col){ col.getHSL(hsl); if(hsl.s>0.2 && hsl.h>0.2 && hsl.h<0.5){ // greenish
      o.geometry.computeBoundingBox(); const bb=o.geometry.boundingBox;
      const sz=Math.hypot(bb.max.x-bb.min.x,bb.max.y-bb.min.y,bb.max.z-bb.min.z);
      if(!best||sz>best.sz){ best={sz, cx:(bb.min.x+bb.max.x)/2,cy:(bb.min.y+bb.max.y)/2,cz:(bb.min.z+bb.max.z)/2}; }
    } } } });
  if(best){ const R=best.sz;
    V.camera.position.set(best.cx+R*0.7,best.cy+R*0.5,best.cz+R*0.7); V.controls.target.set(best.cx,best.cy,best.cz);
    V.camera.near=R/2000;V.camera.far=R*50;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); }
  return best;
});
await new Promise(r=>setTimeout(r,2000));
fs.writeFileSync("/tmp/pipe.png", await p.screenshot());
console.log(JSON.stringify(info));
await b.close();
