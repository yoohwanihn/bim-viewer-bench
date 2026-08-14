import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); const W=1200,H=640; await p.setViewport({width:W,height:H});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
// 파일 영역으로 카메라 이동 (piles2 각도)
const info=await p.evaluate(async()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  const tx=cx-R*0.08, ty=cy-R*0.05, tz=mx.z-(mx.z-mn.z)*0.12;
  V.camera.position.set(tx-R*0.01, ty-R*0.02, tz+R*0.05); V.controls.target.set(tx,ty,tz);
  V.camera.near=R/15000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update();
  return {tx,ty,tz,R};
});
await new Promise(r=>setTimeout(r,1500));
// 화면 여러 지점 raycast해서 파일(작은 요소) 찾기
const hit=await p.evaluate(async()=>{ const V=window.__b, m=V.model; const THREE=window.THREE;
  const pts=[[600,340],[500,350],[650,345],[550,335],[700,350]];
  for(const [x,y] of pts){ const mouse={x,y};
    try{ const h=await m.raycast({camera:V.camera,mouse,dom:document.querySelector('#cvwrap canvas')});
      if(h&&h.localId!=null){ 
        // 그 요소의 박스
        const boxes=await m.getBoxes([h.localId]);
        const bb=boxes&&boxes[0];
        return {localId:h.localId, box: bb?{min:[bb.min.x,bb.min.y,bb.min.z].map(v=>+v.toFixed(2)],max:[bb.max.x,bb.max.y,bb.max.z].map(v=>+v.toFixed(2)]}:null };
      }
    }catch(e){ return {err:String(e)}; }
  }
  return {none:true};
});
console.log(JSON.stringify(hit));
fs.writeFileSync("/tmp/pileinfo.png", await p.screenshot());
await b.close();
