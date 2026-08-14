import puppeteer from "puppeteer";
const b = await puppeteer.launch({ executablePath:"/usr/bin/google-chrome-stable", headless:"new", protocolTimeout:120000, args:["--no-sandbox","--use-gl=swiftshader","--enable-unsafe-swiftshader","--window-size=1440,900"] });
const p = await b.newPage(); await p.setViewport({ width:1440, height:900 });
const errs=[]; p.on("pageerror", e=>errs.push(e.message));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐", { waitUntil:"domcontentloaded", timeout:90000 });
await p.waitForFunction(()=>!!window.__bplus && document.getElementById("status")?.textContent?.includes("READY"), { timeout:120000 });
await new Promise(r=>setTimeout(r,800));
console.log("READY");

// 와이어 빌드만 검증(렌더 유발 X): 세그먼트 수 + 빌드 시간
const wb = await p.evaluate(()=>window.__bplus.wireBuild());
console.log("와이어 빌드:", wb);

// 다중 선택 아코디언 (박스 debug)
await p.evaluate(async()=>{ await window.__bplus.boxSelect(500,340,900,520); });
await new Promise(r=>setTimeout(r,1800));
const acc = await p.evaluate(()=>({ selName:document.getElementById("selName").textContent, accCount:document.querySelectorAll("#props .oacc").length,
  firstOpen:document.querySelector("#props .oacc")?.classList.contains("open"),
  firstBodyRows:document.querySelectorAll("#props .oacc.open .obody .prow").length }));
console.log("다중 아코디언:", acc);
await p.evaluate(()=>{ const h=document.querySelectorAll("#props .oacc .ohead"); if(h[2]) h[2].click(); });
await new Promise(r=>setTimeout(r,1200));
const acc2 = await p.evaluate(()=>{ const items=[...document.querySelectorAll("#props .oacc")]; return { openCount:document.querySelectorAll("#props .oacc.open").length, thirdRows: items[2]?.querySelectorAll(".obody .prow").length }; });
console.log("세번째 펼침:", acc2);

// 단일 선택 → 아코디언 아닌 직접 표시
await p.evaluate(async()=>{ await window.__bplus.pick(720,440,false); });
await new Promise(r=>setTimeout(r,1500));
const single = await p.evaluate(()=>({ selName:document.getElementById("selName").textContent.slice(0,30), rows:document.querySelectorAll("#props .prow").length, accs:document.querySelectorAll("#props .oacc").length }));
console.log("단일 선택:", single);

console.log("에러:", errs.length? errs : "없음 ✅");
await b.close();
