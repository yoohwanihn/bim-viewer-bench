import puppeteer from "puppeteer";
const b = await puppeteer.launch({ executablePath:"/usr/bin/google-chrome-stable", headless:"new", protocolTimeout:240000, args:["--no-sandbox","--use-gl=swiftshader","--enable-unsafe-swiftshader","--window-size=1440,900"] });
const p = await b.newPage(); await p.setViewport({ width:1440, height:900 });
const errs=[]; p.on("pageerror", e=>errs.push(e.message));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐", { waitUntil:"domcontentloaded", timeout:90000 });
await p.waitForFunction(()=>!!window.__bplus && document.getElementById("status")?.textContent?.includes("READY"), { timeout:120000 });
await new Promise(r=>setTimeout(r,800));
console.log("READY");

// 1) 투시
await p.click("#btnXray"); await new Promise(r=>setTimeout(r,1500));
console.log("투시 ON:", await p.evaluate(()=>({ xrayBtn:document.getElementById("btnXray").classList.contains("on"), edgeVisible:window.__bplus.edgeVisible(), opacity:window.__bplus.surfOpacity() })));
await p.click("#btnXray"); await new Promise(r=>setTimeout(r,1200));
console.log("투시 OFF:", await p.evaluate(()=>({ edgeVisible:window.__bplus.edgeVisible(), opacity:window.__bplus.surfOpacity() })));

// 2) 와이어 (buildWireframe)
const t0=Date.now();
await p.click("#btnWire"); await new Promise(r=>setTimeout(r,3000));
console.log("와이어 ON:", await p.evaluate(()=>({ wireBtn:document.getElementById("btnWire").classList.contains("on"), wire:window.__bplus.wireInfo(), edgeVisible:window.__bplus.edgeVisible(), opacity:window.__bplus.surfOpacity() })), " 빌드경과", ((Date.now()-t0)/1000).toFixed(1)+"s");
await p.click("#btnWire"); await new Promise(r=>setTimeout(r,1200));
console.log("와이어 OFF:", await p.evaluate(()=>({ wire:window.__bplus.wireInfo(), edgeVisible:window.__bplus.edgeVisible(), opacity:window.__bplus.surfOpacity() })));

// 3) 다중 선택 아코디언 (드래그 대신 debug boxSelect 사용 → 스크린샷/렌더 무관)
await p.evaluate(async()=>{ await window.__bplus.boxSelect(500,340,900,520); });
await new Promise(r=>setTimeout(r,1800));
const acc = await p.evaluate(()=>({ selName:document.getElementById("selName").textContent, accCount:document.querySelectorAll("#props .oacc").length,
  firstOpen:document.querySelector("#props .oacc")?.classList.contains("open"),
  firstBodyRows:document.querySelectorAll("#props .oacc.open .obody .prow").length }));
console.log("다중 아코디언:", acc);
// 두 번째 항목 펼치기
await p.evaluate(()=>{ const h=document.querySelectorAll("#props .oacc .ohead"); if(h[2]) h[2].click(); });
await new Promise(r=>setTimeout(r,1200));
const acc2 = await p.evaluate(()=>{ const items=[...document.querySelectorAll("#props .oacc")]; return { openCount:document.querySelectorAll("#props .oacc.open").length, thirdRows: items[2]?.querySelectorAll(".obody .prow").length }; });
console.log("세번째 펼침:", acc2);

console.log("에러:", errs.length? errs : "없음 ✅");
await b.close();
