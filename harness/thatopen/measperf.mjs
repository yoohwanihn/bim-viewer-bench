import puppeteer from "puppeteer"; 
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1200,height:720});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
const info=await p.evaluate(()=>{ const V=window.__b;
  // 렌더러 접근: scene traverse로 통계
  let scene=V.model.object; while(scene.parent)scene=scene.parent;
  let meshCount=0,lineCount=0,lineSegs=0,meshTris=0;
  scene.traverse(o=>{ if(o.isLineSegments){ lineCount++; const pos=o.geometry.attributes.position; if(pos)lineSegs+=pos.count/2; }
    else if(o.isMesh){ meshCount++; const idx=o.geometry.index; if(idx)meshTris+=idx.count/3; } });
  return { meshCount, lineCount, lineSegs, meshTris };
});
// renderer.info via 별도 훅 필요 — window.__b에 renderer 없으면 스킵. 대신 HUD tris
const hud=await p.evaluate(()=>({tris:document.getElementById("tris")?.textContent, load:document.getElementById("load")?.textContent, size:document.getElementById("size")?.textContent}));
console.log("ThatOpen+ 용담본댐:", JSON.stringify({...info, hud}));
await b.close();
