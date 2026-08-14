import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
const info=await p.evaluate(async()=>{ const m=window.__b.model;
  const ids=await m.getLocalIds();  // fragments localId 목록
  const sample=ids.slice(0,10);
  // localId → expressID 매핑 API 존재 여부 탐색
  const methods=Object.getOwnPropertyNames(Object.getPrototypeOf(m)).filter(n=>/express|guid|localId|getItem|attribute/i.test(n));
  return { count:ids.length, min:Math.min(...ids), max:Math.max(...ids), sample, methods };
});
console.log(JSON.stringify(info));
await b.close();
