import { Viewer, XKTLoaderPlugin } from "@xeokit/xeokit-sdk";
import Stats from "stats.js";

const qs = new URLSearchParams(location.search);
const modelName = qs.get("model") || "용담본댐";
const src = `./data/${encodeURIComponent(modelName)}.xkt`;
const log = (k,v)=>{const e=document.getElementById(k); if(e)e.textContent=v;};

const viewer = new Viewer({ canvasId:"cv", transparent:false });
window.__x = viewer;
viewer.scene.canvas.backgroundColor = [0.078,0.094,0.114];

const stats = new Stats(); stats.showPanel(0); document.body.appendChild(stats.dom);
function raf(){ stats.begin(); stats.end();
  const m=performance.memory; if(m) log("heap",(m.usedJSHeapSize/1048576).toFixed(0)+" MB");
  requestAnimationFrame(raf);
} raf();

const tDl0 = performance.now();
const loader = new XKTLoaderPlugin(viewer);
const model = loader.load({ id:"m", src, edges:true });
let firstMeta=false;
fetch(src,{method:"HEAD"}).then(r=>{ const len=r.headers.get("content-length"); if(len) log("size",(len/1048576).toFixed(2)+" MB (XKT)"); });

model.on("loaded", ()=>{
  const tLoad = performance.now() - tDl0;
  log("load", tLoad.toFixed(0)+" ms");
  log("tti", tLoad.toFixed(0)+" ms");
  try{ log("tris",(model.numTriangles||viewer.scene.numTriangles||0).toLocaleString()); }catch{}
  try{ viewer.cameraFlight.jumpTo(model); }catch{}
  document.getElementById("status").textContent = "READY — 마우스로 회전하며 FPS 확인";
});
model.on("error", (e)=>{ document.getElementById("status").textContent="ERROR: "+e; });
