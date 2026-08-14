import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
// sizeLen 및 휠 직후 상태를 훅으로 노출: __b엔 없으니 wheel 디스패치 후 값 추정 불가 → 대신 sizeLen 계산
const info=await p.evaluate(()=>{ const V=window.__b, bx=V.box; const sz=bx.getSize(new (V.controls.target.constructor)());
  return { sizeLen_boxDiag:+sz.length().toFixed(1), dist:+V.camera.position.distanceTo(V.controls.target).toFixed(1) }; });
console.log("box diag:", info.sizeLen_boxDiag, " dist:", info.dist);
// 실제 wheel 후 거리 변화(mouse.wheel)
await p.mouse.move(600,350);
const before=await p.evaluate(()=>window.__b.camera.position.distanceTo(window.__b.controls.target));
await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,500));
const after=await p.evaluate(()=>window.__b.camera.position.distanceTo(window.__b.controls.target));
console.log("휠1회(-120): "+before.toFixed(1)+" → "+after.toFixed(1)+" (이동 "+(before-after).toFixed(1)+"m)");
await b.close();
