import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,120)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
// 커서 위치(모델 위)에서 휠 줌 → 카메라가 그 지점 방향으로 이동하는지
const before=await p.evaluate(()=>{ const V=window.__b; return {pos:V.camera.position.toArray(), tgt:V.controls.target.toArray()}; });
// 화면 특정 위치에 휠 이벤트(줌인)
await p.mouse.move(650,380);
for(let i=0;i<5;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,60)); }
await new Promise(r=>setTimeout(r,300));
const after=await p.evaluate(()=>{ const V=window.__b; return {pos:V.camera.position.toArray(), tgt:V.controls.target.toArray()}; });
const dPos=Math.hypot(after.pos[0]-before.pos[0],after.pos[1]-before.pos[1],after.pos[2]-before.pos[2]);
const dTgt=Math.hypot(after.tgt[0]-before.tgt[0],after.tgt[1]-before.tgt[1],after.tgt[2]-before.tgt[2]);
console.log("휠 줌인5회 → 카메라이동:"+dPos.toFixed(1)+"m, target이동:"+dTgt.toFixed(1)+"m (target이동>0이면 zoomToCursor 동작)");
console.log("errors:", errs.length?errs:"none");
await b.close();
