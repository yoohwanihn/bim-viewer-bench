import puppeteer from "puppeteer";
const models=[["용담본댐","용담본댐"],["충주본댐","충주본댐"],["운문댐-보조여수로","운문댐"],["용담제1수력","용담제1수력"],["충주댐-제1발전소","충주댐"]];
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--disable-setuid-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--disable-dev-shm-usage","--js-flags=--max-old-space-size=4096"]});
for(const [file,label] of models){
  const pg=await b.newPage(); await pg.setViewport({width:1400,height:900});
  const t0=Date.now();
  try{ await pg.goto(`http://localhost:8092/viewerXplus.html?model=${encodeURIComponent(file)}`,{waitUntil:"load",timeout:120000}); }catch(e){}
  await pg.waitForFunction(()=>/READY|ERROR/.test(document.getElementById("status").textContent),{timeout:180000}).catch(()=>{});
  const r=await pg.evaluate(()=>({load:document.getElementById("load").textContent,nobj:document.getElementById("nobj").textContent,status:document.getElementById("status").textContent})).catch(()=>({}));
  const wall=((Date.now()-t0)/1000).toFixed(1);
  console.log(`${label}: load=${r.load} nobj=${r.nobj} wall=${wall}s status=${(r.status||"").slice(0,20)}`);
  await pg.close();
}
await b.close();
