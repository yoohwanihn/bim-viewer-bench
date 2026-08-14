import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:180000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4500));
async function stat(){ return await p.evaluate(()=>{ const V=window.__b; let s=V.model.object; while(s.parent)s=s.parent;
  let mesh=0,tris=0; V.model.object.traverse(o=>{ if(o.isMesh){mesh++; const idx=o.geometry.index; if(idx)tris+=idx.count/3;} });
  return {mesh, tris:Math.round(tris), hudTris:document.getElementById("tris")?.textContent}; }); }
const s0=await stat();
// 반복: 회전 + 줌인 x 8
for(let i=0;i<6;i++){
  await p.mouse.move(500,300); await p.mouse.down(); await p.mouse.move(560,340,{steps:5}); await p.mouse.up();
  await p.mouse.move(500,300); for(let j=0;j<4;j++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,30)); }
  await new Promise(r=>setTimeout(r,120));
}
await new Promise(r=>setTimeout(r,1500));
const s1=await stat();
console.log("조작 전:", JSON.stringify(s0));
console.log("반복(회전+줌 8회) 후:", JSON.stringify(s1));
console.log("메시 증가:", s1.mesh-s0.mesh, " 삼각형 증가:", s1.tris-s0.tris);
await b.close();
