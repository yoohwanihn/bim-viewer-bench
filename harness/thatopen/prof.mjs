import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=충주댐-제1발전소",{waitUntil:"load",timeout:180000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4500));
// 밀집 장비부로 줌인
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max; const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  V.camera.position.set(cx+R*0.10,cy+R*0.08,cz+R*0.10); V.controls.target.set(cx,cy,cz); V.camera.near=R/8000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,2000));
// 프레임 시간 측정 헬퍼: N프레임 평균 render 시간
async function measure(label){
  const r=await p.evaluate(async()=>{ const V=window.__b;
    // scene/renderer 접근: __b엔 renderer 없음 → requestAnimationFrame 간격으로 프레임시간 측정
    return await new Promise(res=>{ let n=0,t0=performance.now(),last=t0,frames=[];
      function tick(){ const now=performance.now(); frames.push(now-last); last=now; n++;
        if(n>=40){ frames.sort((a,b)=>a-b); res({median:frames[20].toFixed(1), p90:frames[36].toFixed(1)}); }
        else requestAnimationFrame(tick); }
      requestAnimationFrame(tick);
    });
  });
  console.log(label, JSON.stringify(r));
}
await measure("[엣지 ON, idle]");
// 엣지 숨기고 측정
await p.evaluate(()=>{ let s=window.__b.model.object; while(s.parent)s=s.parent; s.traverse(o=>{if(o.isLineSegments)o.visible=false;}); });
await new Promise(r=>setTimeout(r,500));
await measure("[엣지 OFF, idle]");
// 엣지 다시 켜고, dirty 계속 유발(줌 시뮬레이션)하며 측정
await p.evaluate(()=>{ let s=window.__b.model.object; while(s.parent)s=s.parent; s.traverse(o=>{if(o.isLineSegments)o.visible=true;}); });
await p.evaluate(()=>{ const V=window.__b; window.__zoomer=setInterval(()=>{ V.camera.position.multiplyScalar(0.999); V.controls.update(); V.controls.dispatchEvent&&V.controls.dispatchEvent({type:'change'}); }, 8); });
await new Promise(r=>setTimeout(r,1500));
await measure("[엣지 ON, 줌 조작중]");
await b.close();
