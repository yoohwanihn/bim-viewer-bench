import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:90000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:150000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const info=await p.evaluate(()=>{ const V=window.__b;
  const bx=V.box; const mc=[(bx.min.x+bx.max.x)/2,(bx.min.y+bx.max.y)/2,(bx.min.z+bx.max.z)/2];
  // 엣지 그룹 위치 및 실제 world bbox
  let eg=null; V.scene?V.scene:null;
  // scene 접근: edgeGroup은 window에 없음 → traverse로 LineSegments 찾기
  let lineWorld=null, linePos=null;
  const THREE=window.THREE||null;
  // 모델 object의 부모 scene
  let scene=V.model.object; while(scene.parent) scene=scene.parent;
  scene.traverse(o=>{ if(o.isLineSegments){ linePos=[o.position.x,o.position.y,o.position.z];
    o.geometry.computeBoundingBox(); const bb=o.geometry.boundingBox;
    lineWorld=[ (bb.min.x+bb.max.x)/2+o.position.x, (bb.min.y+bb.max.y)/2+o.position.y, (bb.min.z+bb.max.z)/2+o.position.z ]; } });
  return { modelBoxCenter:mc.map(v=>+v.toFixed(1)), linePos:linePos&&linePos.map(v=>+v.toFixed(1)), lineWorldCenter:lineWorld&&lineWorld.map(v=>+v.toFixed(1)) };
});
console.log(JSON.stringify(info));
await b.close();
