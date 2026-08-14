import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,120)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
async function st(){ return await p.evaluate(()=>{ const V=window.__b; return {d:V.camera.position.distanceTo(V.controls.target), t:V.controls.target.toArray().map(v=>+v.toFixed(1))}; }); }
async function zoom(x,y,dy,n){ await p.mouse.move(x,y); for(let i=0;i<n;i++){ await p.mouse.wheel({deltaY:dy}); await new Promise(r=>setTimeout(r,40)); } }
const s0=await st();
await zoom(750,460,-120,10);          // 우하단 커서로 줌인 10회
const s1=await st();
await zoom(750,460,-120,20);           // 매우 근접까지 20회
const s2=await st();
await zoom(750,460,-120,5);             // 근접상태 5회 추가(멈춤 테스트)
const s3=await st();
console.log("camTgt거리: "+s0.d.toFixed(0)+" → "+s1.d.toFixed(1)+" → "+s2.d.toFixed(2)+" → "+s3.d.toFixed(2));
console.log("근접 5회 추가시 이동:", (s2.d-s3.d).toFixed(3)+"m (0아니면 멈춤없음)");
console.log("피벗(target) 추종: "+JSON.stringify(s0.t)+" → "+JSON.stringify(s3.t)+"  이동="+Math.hypot(s3.t[0]-s0.t[0],s3.t[1]-s0.t[1],s3.t[2]-s0.t[2]).toFixed(1)+"m");
console.log("errors:", errs.length?errs:"none");
await b.close();
