import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
const errs=[]; p.on("pageerror",e=>errs.push(String(e).slice(0,120)));
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
// fragments.update 호출 횟수 카운트 (throttle 확인)
await p.evaluate(()=>{ const fr=window.__b.model; window.__uc=0;
  // fragments 인스턴스 접근이 어려우니, 대신 조작 후 정상 렌더 여부만
});
// 회전+줌 반복하며 에러/정상 확인
for(let i=0;i<4;i++){ await p.mouse.move(500,300); await p.mouse.down(); await p.mouse.move(550,330,{steps:4}); await p.mouse.up(); await p.mouse.move(500,300); for(let j=0;j<3;j++)await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,100)); }
await new Promise(r=>setTimeout(r,800));
const st=await p.evaluate(()=>({status:document.getElementById("status").textContent, tris:document.getElementById("tris").textContent}));
console.log("조작 후 상태:", JSON.stringify(st), " errors:", errs.length?errs:"none");
await b.close();
