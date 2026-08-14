import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,120)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3500));
const edgeVis=()=>p.evaluate(()=>{ let s=window.__b.model.object; while(s.parent)s=s.parent; let v=null; s.traverse(o=>{if(o.isLineSegments)v=o.parent.visible;}); return v; });
await p.mouse.click(600,380); await new Promise(r=>setTimeout(r,800));   // 선택
const before=await edgeVis();
await p.click("#btnHide"); await new Promise(r=>setTimeout(r,600));       // 숨기기
const afterHide=await edgeVis();
await p.click("#btnShowAll"); await new Promise(r=>setTimeout(r,600));    // 모두표시(메뉴 아님-직접 호출)
// 모두표시는 메뉴 안: btnMore 먼저
await p.click("#btnMore"); await new Promise(r=>setTimeout(r,200)); await p.click("#btnShowAll"); await new Promise(r=>setTimeout(r,600));
const afterShow=await edgeVis();
console.log("엣지 visible — 선택직후:"+before+" 숨기기후:"+afterHide+" 모두표시후:"+afterShow);
console.log("errors:", errs.length?errs:"none");
await b.close();
