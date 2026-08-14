import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
const info=await p.evaluate(async()=>{ const V=window.__b, m=V.model; const out={};
  // 선택 요소의 render-space bbox
  try{ const boxes=await m.getBoxes([38127]); if(boxes&&boxes[0]){ const bb=boxes[0];
    out.elemBox={min:[bb.min.x,bb.min.y,bb.min.z].map(v=>+v.toFixed(3)), max:[bb.max.x,bb.max.y,bb.max.z].map(v=>+v.toFixed(3))}; } }catch(e){ out.boxErr=String(e); }
  // 엣지 LineSegments: 그 영역 근처 정점 bbox
  let scene=m.object; while(scene.parent) scene=scene.parent;
  let ls=null; scene.traverse(o=>{ if(o.isLineSegments) ls=o; });
  if(ls && out.elemBox){ const pos=ls.geometry.attributes.position; const off=ls.position;
    const eb=out.elemBox; const pad=2.0;
    let mnx=1e9,mny=1e9,mnz=1e9,mxx=-1e9,mxy=-1e9,mxz=-1e9,cnt=0;
    for(let i=0;i<pos.count;i++){ const x=pos.getX(i)+off.x, y=pos.getY(i)+off.y, z=pos.getZ(i)+off.z;
      if(x>eb.min[0]-pad&&x<eb.max[0]+pad&&y>eb.min[1]-pad&&y<eb.max[1]+pad&&z>eb.min[2]-pad&&z<eb.max[2]+pad){
        cnt++; if(x<mnx)mnx=x;if(x>mxx)mxx=x;if(y<mny)mny=y;if(y>mxy)mxy=y;if(z<mnz)mnz=z;if(z>mxz)mxz=z; } }
    out.edgeNearBox={min:[mnx,mny,mnz].map(v=>+v.toFixed(3)),max:[mxx,mxy,mxz].map(v=>+v.toFixed(3)),cnt};
    out.diffMin=[mnx-eb.min[0],mny-eb.min[1],mnz-eb.min[2]].map(v=>+v.toFixed(3));
    out.diffMax=[mxx-eb.max[0],mxy-eb.max[1],mxz-eb.max[2]].map(v=>+v.toFixed(3));
  }
  return out;
});
console.log(JSON.stringify(info,null,1));
await b.close();
