import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
const edgeVis=()=>p.evaluate(()=>{ let s=window.__b.model.object; while(s.parent)s=s.parent; let v=null; s.traverse(o=>{if(o.isLineSegments)v=o.parent.visible;}); return v; });
const sbOpen=()=>p.evaluate(()=>getComputedStyle(document.getElementById('sidebar')).display);
// 모델 중앙 클릭 (댐 면)
await p.mouse.click(480,290); await new Promise(r=>setTimeout(r,900));
console.log("선택 사이드바:", await sbOpen(), " 엣지:", await edgeVis());
await p.evaluate(()=>document.getElementById("btnHide").click()); await new Promise(r=>setTimeout(r,700));
console.log("숨기기 후 → 엣지:", await edgeVis());
fs.writeFileSync("/tmp/edgehide.png", await p.screenshot());
await b.close();
