import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1000,height:600});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
// 팬으로 댐면 한 지점 중앙에, 줌 강하게
await p.mouse.move(500,300); await p.mouse.down({button:'right'}); await p.mouse.move(560,340,{steps:5}); await p.mouse.up({button:'right'});
await p.mouse.move(500,300); for(let i=0;i<20;i++){ await p.mouse.wheel({deltaY:-120}); await new Promise(r=>setTimeout(r,15)); }
await new Promise(r=>setTimeout(r,600));
const st=await p.evaluate(()=>({dist:+window.__b.camera.position.distanceTo(window.__b.controls.target).toFixed(2), near:+window.__b.camera.near.toFixed(3)}));
fs.writeFileSync("/tmp/close.png", await p.screenshot());
console.log("근접 줌 상태:", JSON.stringify(st));
await b.close();
