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
const cvs='#cvwrap canvas';
const results=[];
for(const [x,y] of [[250,500],[350,505],[450,500],[300,495],[400,510],[500,505],[200,495]]){
  const r=await p.evaluate(async(x,y,cvs)=>{ const V=window.__b,m=V.model;
    try{ const hit=await m.raycast({camera:V.camera,mouse:{x,y},dom:document.querySelector(cvs)});
      if(hit&&hit.localId!=null){ const boxes=await m.getBoxes([hit.localId]); const bb=boxes&&boxes[0];
        let data=null; try{ const d=await m.getItemsData([hit.localId]); data=d&&d[0]; }catch(e){}
        const dims=bb?[+(bb.max.x-bb.min.x).toFixed(2),+(bb.max.y-bb.min.y).toFixed(2),+(bb.max.z-bb.min.z).toFixed(2)]:null;
        return {localId:hit.localId, dims, name:data?.Name?.value||data?._category?.value||JSON.stringify(Object.keys(data||{})).slice(0,80)};
      } }catch(e){ return {err:String(e).slice(0,60)}; }
    return null; }, x, y, cvs);
  if(r) results.push(r);
}
console.log(JSON.stringify(results,null,1));
await b.close();
