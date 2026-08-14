import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
// 클라 내부 타이밍 측정용 훅 주입
await p.evaluateOnNewDocument(()=>{ window.__t={}; const of=window.fetch;
  window.fetch=async(...a)=>{ const s=performance.now(); const r=await of(...a); const ab=r.arrayBuffer.bind(r);
    r.arrayBuffer=async()=>{ const buf=await ab(); window.__t.fetchMs=performance.now()-s; window.__t.bytes=buf.byteLength; return buf; }; return r; };
});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,1000));
const t=await p.evaluate(()=>({fetchMs:window.__t.fetchMs, MB:(window.__t.bytes/1048576).toFixed(1), load:document.getElementById("load")?.textContent}));
console.log("용담본댐 (localhost):", JSON.stringify(t));
await b.close();
