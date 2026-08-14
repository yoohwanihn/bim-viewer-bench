import puppeteer from "puppeteer";
const SS="/tmp/claude-1000/-mnt-c-Users-USER/3bb9bfdd-292e-4ecd-8c90-6242da608832/scratchpad/";
const b = await puppeteer.launch({ executablePath:"/usr/bin/google-chrome-stable", headless:"new", args:["--no-sandbox","--use-gl=swiftshader","--enable-unsafe-swiftshader","--window-size=1440,900"] });
const p = await b.newPage(); await p.setViewport({ width:1440, height:900 });
p.on("pageerror", e=>console.log("PAGEERR:", e.message));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐", { waitUntil:"domcontentloaded", timeout:60000 });
await p.waitForFunction(()=>document.getElementById("status")?.textContent?.includes("READY"), { timeout:90000 });
await new Promise(r=>setTimeout(r,800));
console.log("READY");

// buildWireframe 타이밍/규모를 페이지 내부에서 직접 측정 (렌더 스톨 회피 위해 evaluate로)
const info = await p.evaluate(async ()=>{
  const m=window.__b.model, THREE=window.__THREE;
  let meshN=0, totalVerts=0, sample=[];
  m.object.traverse(o=>{ if(o.isMesh && o.geometry){ meshN++;
    const g=o.geometry; const pos=g.attributes&&g.attributes.position;
    const idx=g.index; const triCount = idx? idx.count/3 : (pos?pos.count/3:0);
    totalVerts += pos?pos.count:0;
    if(sample.length<5) sample.push({ posCount:pos?pos.count:0, indexed:!!idx, indexCount:idx?idx.count:0, groups:g.groups?g.groups.length:0 });
  }});
  return { meshN, totalVerts, sample };
});
console.log("메시 규모:", JSON.stringify(info));

// 실제 wire 클릭 (10초 타임아웃 감시)
const t0=Date.now();
await p.click("#btnWire");
// 페이지가 살아있는지 3초마다 확인 (최대 20초)
let alive=false, wireLineSegs=0;
for(let i=0;i<10;i++){
  await new Promise(r=>setTimeout(r,2000));
  try{ const r=await Promise.race([ p.evaluate(()=>{ let n=0; window.__b && window.__b.model; return document.getElementById("btnWire").classList.contains("on"); }), new Promise((_,rej)=>setTimeout(()=>rej(new Error("eval-timeout")),3000)) ]);
    alive=true; console.log(`  ${((Date.now()-t0)/1000).toFixed(1)}s wireOn=${r}`); if(r) break;
  }catch(e){ console.log(`  ${((Date.now()-t0)/1000).toFixed(1)}s 페이지 응답없음: ${e.message}`); }
}
await p.screenshot({ path:SS+"chk-wire.png" }).catch(()=>console.log("스샷 실패"));
console.log("완료, 경과", ((Date.now()-t0)/1000).toFixed(1)+"s");
await b.close();
