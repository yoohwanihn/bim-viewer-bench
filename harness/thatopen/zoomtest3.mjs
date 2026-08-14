import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const r=await p.evaluate(()=>{ const V=window.__b; const cv=document.querySelector('#cvwrap canvas');
  const t0=V.controls.target.clone();
  // 오른쪽 아래(700,450)에 clientX/Y 실은 wheel 8회 디스패치
  for(let i=0;i<8;i++){ cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-120,clientX:750,clientY:460,bubbles:true,cancelable:true})); }
  const t1=V.controls.target.clone();
  const dTgt=t0.distanceTo(t1);
  // target이 화면상 어느쪽으로 갔나(대략): x/z 변화
  return { targetMoved:+dTgt.toFixed(1), t0:[+t0.x.toFixed(1),+t0.z.toFixed(1)], t1:[+t1.x.toFixed(1),+t1.z.toFixed(1)] };
});
console.log("커서(750,460 우하단) 휠8회 → target이동:"+r.targetMoved+"m  ("+r.t0+" → "+r.t1+")  (0보다 크면 커서방향 피벗추종 동작)");
await b.close();
