import puppeteer from "puppeteer";
const model = process.argv[2] || "용담본댐";
const maxMem = process.argv[3] || "4096";
const b = await puppeteer.launch({ headless: "new", executablePath: process.env.CHROME || "/usr/bin/google-chrome", args:[
  "--no-sandbox","--disable-setuid-sandbox","--use-gl=angle","--use-angle=swiftshader",
  "--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--disable-dev-shm-usage",
  `--js-flags=--max-old-space-size=${maxMem}`]});
const pg = await b.newPage();
const errs=[]; pg.on("console",m=>{ if(m.type()==="error") errs.push(m.text().slice(0,160)); });
pg.on("pageerror",e=>errs.push("PAGEERR: "+e.message.slice(0,160)));
let crashed=false; pg.on("error",e=>{ crashed=true; errs.push("TABCRASH: "+e.message.slice(0,120)); });
try { await pg.goto(`http://localhost:8090/viewerA.html?model=${encodeURIComponent(model)}`,{waitUntil:"load",timeout:60000}); }
catch(e){ errs.push("GOTO: "+e.message.slice(0,100)); }
try { await pg.waitForFunction(()=>document.getElementById("status")?.textContent?.match(/READY|ERROR|CRASH/),{timeout:300000}); } catch {}
await new Promise(r=>setTimeout(r,1000));
let hud={};
try { hud = await pg.evaluate(()=>({size:document.getElementById("size").textContent,parse:document.getElementById("parse").textContent,load:document.getElementById("load").textContent,tti:document.getElementById("tti").textContent,tris:document.getElementById("tris").textContent,heap:document.getElementById("heap").textContent,status:document.getElementById("status").textContent})); }
catch(e){ hud={ err:"eval fail (likely crash)" }; }
console.log(JSON.stringify({ model, crashed, ...hud, errors: errs.slice(0,4) }, null, 2));
await b.close();
