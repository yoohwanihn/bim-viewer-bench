// config A: 브라우저가 원본 IFC를 직접 파싱(web-ifc)→fragment 생성→렌더. 클라 파싱 한계 측정.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import * as FRAGS from "@thatopen/fragments";
import Stats from "stats.js";

const qs = new URLSearchParams(location.search);
const modelName = qs.get("model") || "용담본댐";
const ifcUrl = `./model/${encodeURIComponent(modelName)}.ifc`;
const log = (k, v) => { const el = document.getElementById(k); if (el) el.textContent = v; };
let heapPeak = 0;

const scene = new THREE.Scene(); scene.background = new THREE.Color(0x14181d);
const camera = new THREE.PerspectiveCamera(60, innerWidth/innerHeight, 0.1, 1e6);
const renderer = new THREE.WebGLRenderer({ antialias:true, powerPreference:"high-performance" });
renderer.setSize(innerWidth,innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio,2));
document.body.appendChild(renderer.domElement);
scene.add(new THREE.AmbientLight(0xffffff,1.2));
const dir=new THREE.DirectionalLight(0xffffff,2); dir.position.set(1,2,1); scene.add(dir);
const controls=new OrbitControls(camera,renderer.domElement);
let needsUpdate=true; controls.addEventListener("change",()=>needsUpdate=true);
addEventListener("resize",()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
const stats=new Stats(); stats.showPanel(0); document.body.appendChild(stats.dom);

// 워커 자체 호스팅(폐쇄망·보안성 대응) — unpkg CDN fetch 대신 로컬 서빙. node sync-worker.mjs로 동기화.
const fragments = new FRAGS.FragmentsModels(new URL("./fragments-worker.mjs", import.meta.url).href);

async function main(){
  const tDl0=performance.now();
  const ifcBytes=new Uint8Array(await (await fetch(ifcUrl)).arrayBuffer());
  log("size",(ifcBytes.length/1048576).toFixed(1)+" MB (IFC)");
  log("download",(performance.now()-tDl0).toFixed(0)+" ms");

  // 브라우저에서 IFC → fragment 변환 (핵심 측정)
  const importer=new FRAGS.IfcImporter();
  importer.wasm={ path: location.origin+"/webifc/", absolute:true };
  let lastPct=-1;
  const tConv0=performance.now();
  const fragBytes=await importer.process({ bytes: ifcBytes, progressCallback:(p)=>{
    const pct=Math.floor(p*100); if(pct!==lastPct&&pct%10===0){log("parse",pct+"% …");lastPct=pct;}
    const m=performance.memory; if(m&&m.usedJSHeapSize>heapPeak)heapPeak=m.usedJSHeapSize;
  }});
  const convMs=performance.now()-tConv0;
  log("parse",convMs.toFixed(0)+" ms (브라우저 파싱+변환)");

  const tLoad0=performance.now();
  const model=await fragments.load(fragBytes.buffer,{modelId:modelName});
  model.useCamera(camera); scene.add(model.object); await fragments.update(true);
  log("load",(performance.now()-tLoad0).toFixed(0)+" ms");

  const box=model.box||new THREE.Box3().setFromObject(model.object);
  const c=box.getCenter(new THREE.Vector3()); const s=box.getSize(new THREE.Vector3()).length()||100;
  camera.position.copy(c).add(new THREE.Vector3(s*0.6,s*0.5,s*0.6)); controls.target.copy(c); controls.update();
  camera.near=s/1000; camera.far=s*10; camera.updateProjectionMatrix();
  log("tti",(performance.now()-tDl0).toFixed(0)+" ms");
  log("heap",(heapPeak/1048576).toFixed(0)+" MB (peak)");
  document.getElementById("status").textContent="READY — 브라우저 직접 파싱 완료";
}
function animate(){
  stats.begin();
  if(needsUpdate){fragments.update();needsUpdate=false;}
  controls.update(); renderer.render(scene,camera);
  log("tris",renderer.info.render.triangles.toLocaleString()); log("calls",renderer.info.render.calls.toString());
  const m=performance.memory; if(m){if(m.usedJSHeapSize>heapPeak)heapPeak=m.usedJSHeapSize;}
  stats.end(); requestAnimationFrame(animate);
}
animate();
main().catch(e=>{document.getElementById("status").textContent="ERROR/CRASH: "+e.message;console.error(e);});
