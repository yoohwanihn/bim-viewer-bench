import puppeteer from "puppeteer";
const model = process.argv[2] || "용담본댐";
const b = await puppeteer.launch({ headless: "new",
  args:["--no-sandbox","--disable-setuid-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--disable-dev-shm-usage"] });
const pg = await b.newPage();
const errs=[]; pg.on("console",m=>{ if(m.type()==="error") errs.push(m.text().slice(0,200)); });
pg.on("pageerror",e=>errs.push("PAGEERROR: "+e.message.slice(0,200)));
await pg.goto(`http://localhost:8090/viewerB.html?model=${encodeURIComponent(model)}`,{waitUntil:"load",timeout:60000});
let status="(timeout)";
try{ await pg.waitForFunction(()=>document.getElementById("status")?.textContent?.includes("READY"),{timeout:120000}); status="READY"; }catch{}
await new Promise(r=>setTimeout(r,1500));
const hud = await pg.evaluate(()=>({
  size:document.getElementById("size").textContent,
  download:document.getElementById("download").textContent,
  load:document.getElementById("load").textContent,
  tti:document.getElementById("tti").textContent,
  tris:document.getElementById("tris").textContent,
  calls:document.getElementById("calls").textContent }));
console.log(JSON.stringify({model,status,...hud,errors:errs.slice(0,5)},null,2));
await b.close();
