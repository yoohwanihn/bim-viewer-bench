import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const pg=await b.newPage(); await pg.setViewport({width:1000,height:700});
await pg.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:90000});
await pg.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:120000}).catch(()=>{});
await new Promise(r=>setTimeout(r,1500));
console.log(await pg.evaluate(()=>{const m=window.__b.model;let s=null;m.object.traverse(o=>{if(o.isMesh&&!s)s={mat:o.material.type,color:o.material.color?o.material.color.getHexString():null,vertexColors:o.material.vertexColors,flatShading:o.material.flatShading,roughness:o.material.roughness,metalness:o.material.metalness};});return JSON.stringify(s);}));
await b.close();
