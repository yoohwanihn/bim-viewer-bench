import puppeteer from "puppeteer";
const model=process.argv[2]||"용담본댐";
const b=await puppeteer.launch({headless:"new",args:["--no-sandbox","--disable-setuid-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--disable-dev-shm-usage"]});
const pg=await b.newPage(); const errs=[]; pg.on("console",m=>{if(m.type()==="error")errs.push(m.text().slice(0,160));}); pg.on("pageerror",e=>errs.push("PAGEERR:"+e.message.slice(0,160)));
await pg.goto(`http://localhost:8092/viewerX.html?model=${encodeURIComponent(model)}`,{waitUntil:"load",timeout:60000});
try{ await pg.waitForFunction(()=>document.getElementById("status")?.textContent?.match(/READY|ERROR/),{timeout:120000}); }catch{}
await new Promise(r=>setTimeout(r,1200));
const hud=await pg.evaluate(()=>({size:document.getElementById("size").textContent,load:document.getElementById("load").textContent,tris:document.getElementById("tris").textContent,status:document.getElementById("status").textContent})).catch(()=>({err:"eval fail"}));
console.log(JSON.stringify({model,...hud,errors:errs.slice(0,4)},null,2)); await b.close();
