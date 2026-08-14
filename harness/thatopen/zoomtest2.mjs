import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,120)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
async function state(){ return await p.evaluate(()=>{ const V=window.__b; return {camTgt:V.camera.position.distanceTo(V.controls.target), tgt:V.controls.target.toArray().map(v=>+v.toFixed(1))}; }); }
async function wheelAt(x,y,dy,n){ await p.mouse.move(x,y); for(let i=0;i<n;i++){ await p.mouse.wheel({deltaY:dy}); await new Promise(r=>setTimeout(r,40)); } }
const s0=await state();
await wheelAt(650,380,-120,8);  // 줌인 8회 (커서 우하단)
const s1=await state();
await wheelAt(650,380,-120,15); // 매우 가까이 줌인 15회 더 (근접→멈춤 테스트)
const s2=await state();
await wheelAt(650,380,-120,5);  // 근접 상태에서 5회 더 → 여전히 움직이는지
const s3=await state();
console.log("camTgt거리: 초기="+s0.camTgt.toFixed(1)+" →줌인8="+s1.camTgt.toFixed(2)+" →+15="+s2.camTgt.toFixed(3)+" →+5="+s3.camTgt.toFixed(3));
console.log("근접상태 5회 추가 줌 시 거리변화(멈춤이면 0):", (s2.camTgt-s3.camTgt).toFixed(4));
console.log("target 이동(피벗추종):", "초기",s0.tgt, "→", s3.tgt);
console.log("errors:", errs.length?errs:"none");
await b.close();
