import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1200,height:720});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,140)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
fs.writeFileSync("/tmp/ui_idle.png", await p.screenshot());
// 객체 클릭 → 사이드바 열림
await p.mouse.click(600,380); await new Promise(r=>setTimeout(r,1200));
const sbOpen=await p.evaluate(()=>getComputedStyle(document.getElementById('sidebar')).display);
fs.writeFileSync("/tmp/ui_sel.png", await p.screenshot());
console.log("사이드바 display(선택후):", sbOpen, " errors:", errs.length?errs:"none");
await b.close();
