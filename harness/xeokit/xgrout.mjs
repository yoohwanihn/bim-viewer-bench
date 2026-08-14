import puppeteer from "puppeteer"; import fs from "fs";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1200,height:640});
p.on("pageerror",e=>console.log("PAGEERR:",String(e).slice(0,120)));
p.on("console",m=>{ if(m.type()==="error") console.log("CONSOLE:",m.text().slice(0,120)); });
try{
await p.goto("http://localhost:8092/viewerXplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
const has=await p.evaluate(()=>({v:!!window.__v, x:!!window.__x, status:document.getElementById("status")?.textContent}));
console.log("globals:",JSON.stringify(has));
const vg = has.v?"__v":(has.x?"__x":null);
if(vg){
  await p.evaluate((vg)=>{ const v=window[vg]; const a=v.scene.getAABB(v.scene.visibleObjectIds);
    const cx=(a[0]+a[3])/2,cy=(a[1]+a[4])/2,cz=(a[2]+a[5])/2; const R=Math.hypot(a[3]-a[0],a[4]-a[1],a[5]-a[2]);
    const tx=cx-R*0.08, ty=cy-R*0.05, tz=a[5]-(a[5]-a[2])*0.12;
    v.camera.eye=[tx-R*0.01, ty-R*0.02, tz+R*0.05]; v.camera.look=[tx,ty,tz]; v.camera.up=[0,1,0];
  },vg);
  await new Promise(r=>setTimeout(r,2000));
}
fs.writeFileSync("/tmp/xgrout.png", await p.screenshot());
console.log("saved");
}catch(e){ console.log("ERR:",String(e).slice(0,200)); }
await b.close();
