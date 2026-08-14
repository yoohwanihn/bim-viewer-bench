import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1200,height:720});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,120)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
const idleSb=await p.evaluate(()=>getComputedStyle(document.getElementById('sidebar')).display);
// 선택
await p.mouse.click(600,380); await new Promise(r=>setTimeout(r,1000));
// 숨기기 클릭 → 아이콘 스왑(title 변화)
await p.click("#btnHide"); await new Promise(r=>setTimeout(r,500));
const hideTitle=await p.evaluate(()=>document.getElementById("btnHide").title);
// 더보기 메뉴
await p.click("#btnMore"); await new Promise(r=>setTimeout(r,300));
const menuOpen=await p.evaluate(()=>!document.getElementById("moreMenu").hidden);
// 단면 토글
await p.click("#btnSection"); await new Promise(r=>setTimeout(r,300));
const secOn=await p.evaluate(()=>document.getElementById("btnSection").classList.contains("on"));
const secWrap=await p.evaluate(()=>getComputedStyle(document.getElementById("secWrap")).display);
fs.writeFileSync("/tmp/ui_fn.png", await p.screenshot());
// 닫기
await p.click("#sbClose"); await new Promise(r=>setTimeout(r,400));
const afterClose=await p.evaluate(()=>getComputedStyle(document.getElementById('sidebar')).display);
console.log("idle사이드바:",idleSb," 숨기기후title:",hideTitle," 더보기열림:",menuOpen," 단면on:",secOn,"슬라이더:",secWrap," 닫기후:",afterClose);
console.log("errors:", errs.length?errs:"none");
await b.close();
