import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage(); await p.setViewport({width:1200,height:640});
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:120000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:200000}).catch(()=>{});
await new Promise(r=>setTimeout(r,4000));
await p.evaluate(()=>{ const V=window.__b,bx=V.box,mn=bx.min,mx=bx.max;
  const cx=(mn.x+mx.x)/2,cy=(mn.y+mx.y)/2,cz=(mn.z+mx.z)/2; const R=Math.hypot(mx.x-mn.x,mx.y-mn.y,mx.z-mn.z);
  const tx=cx-R*0.08, ty=cy-R*0.05, tz=mx.z-(mx.z-mn.z)*0.12;
  V.camera.position.set(tx-R*0.01, ty-R*0.02, tz+R*0.05); V.controls.target.set(tx,ty,tz);
  V.camera.near=R/15000;V.camera.far=R*10;V.camera.up.set(0,1,0);V.camera.updateProjectionMatrix();V.controls.update(); });
await new Promise(r=>setTimeout(r,1500));
for(const [x,y] of [[300,500],[400,505],[500,500],[250,495]]){
  await p.mouse.click(x,y); await new Promise(r=>setTimeout(r,900));
  const info=await p.evaluate(async()=>{ const sel=document.getElementById('selName')?.textContent;
    const props=document.getElementById('props')?.innerText?.slice(0,300);
    // 선택된 요소 박스: window.__b 통해 못얻으니 패널의 Local ID 파싱
    return {sel, props};
  });
  if(info.sel && info.sel!=="속성"){ console.log("HIT:", JSON.stringify(info).slice(0,400)); break; }
}
await b.close();
