// xeokit + Speckle 유사 UI/UX (클릭→속성, 객체트리, 격리/숨김/투명, 단면, 측정)
import {
  Viewer, XKTLoaderPlugin, TreeViewPlugin,
  SectionPlanesPlugin, DistanceMeasurementsPlugin, DistanceMeasurementsMouseControl,
  PointerLens
} from "@xeokit/xeokit-sdk";
import Stats from "stats.js";

const qs = new URLSearchParams(location.search);
const modelName = qs.get("model") || "용담본댐";
const src = `./data/${encodeURIComponent(modelName)}.xkt`;
const $ = (id)=>document.getElementById(id);
const setTxt = (id,v)=>{ const e=$(id); if(e) e.textContent=v; };

const viewer = new Viewer({ canvasId:"cv", transparent:false });
viewer.scene.canvas.backgroundColor = [0.078,0.094,0.114];
viewer.cameraControl.doublePickFlyTo = true;
viewer.scene.highlightMaterial.fill = false;
viewer.scene.highlightMaterial.edges = true;
viewer.scene.selectedMaterial.fillColor = [0.15,0.8,1.0];
viewer.scene.selectedMaterial.fillAlpha = 0.4;

setTxt("mname", modelName);
window.__v = viewer;

// FPS
const stats = new Stats(); stats.showPanel(0); stats.dom.style.cssText="position:absolute;left:8px;bottom:8px;z-index:5";
document.body.appendChild(stats.dom);
(function raf(){ stats.begin(); stats.end(); requestAnimationFrame(raf); })();

// 객체 트리
const treeView = new TreeViewPlugin(viewer, {
  containerElement: $("tree"),
  hierarchy: "containment",
  autoExpandDepth: 1
});

// 단면 / 측정 플러그인 (토글로 활성)
const sectionPlanes = new SectionPlanesPlugin(viewer, { overviewVisible:false });
const measurements = new DistanceMeasurementsPlugin(viewer);
const measureCtrl = new DistanceMeasurementsMouseControl(measurements, { pointerLens: new PointerLens(viewer) });
measureCtrl.snapping = true;

// 모델 로드
const t0 = performance.now();
const loader = new XKTLoaderPlugin(viewer);
const model = loader.load({ id:"m", src, edges:true, saoEnabled:true });
fetch(src,{method:"HEAD"}).then(r=>{ const l=r.headers.get("content-length"); if(l) setTxt("size",(l/1048576).toFixed(1)+"MB"); });

model.on("loaded", ()=>{
  setTxt("load", (performance.now()-t0).toFixed(0)+"ms");
  setTimeout(()=>{ try{ setTxt("tris",(viewer.scene.numObjects||0).toLocaleString()+" mesh"); }catch{} },300);
  setTxt("nobj", Object.keys(viewer.metaScene.metaObjects).length.toLocaleString());
  viewer.cameraFlight.jumpTo(model);
  setTxt("status", "READY — 객체 클릭 시 속성 표시");
});
model.on("error", e=> setTxt("status","ERROR: "+e));

// ── 클릭 → 선택 + 속성 패널 ──
let selectedId = null;
function clearSel(){ if(selectedId){ const e=viewer.scene.objects[selectedId]; if(e) e.selected=false; selectedId=null; } }
function selectEntity(id){
  clearSel();
  const e = viewer.scene.objects[id]; if(!e) return;
  e.selected = true; selectedId = id;
  showProps(id);
}
function showProps(id){
  const meta = viewer.metaScene.metaObjects[id];
  const e = viewer.scene.objects[id];
  const rows = [];
  rows.push(["객체 ID", id]);
  if(meta){
    rows.push(["이름", meta.name||"—"]);
    rows.push(["IFC 타입", meta.type||"—"]);
    if(meta.parent) rows.push(["상위", meta.parent.name||meta.parent.id]);
    // 속성셋(있으면)
    const psets = meta.propertySets||[];
    if(psets.length){
      for(const ps of psets){
        for(const p of (ps.properties||[])){
          rows.push([`${ps.name||"Pset"} · ${p.name}`, String(p.value)]);
        }
      }
    }
  }
  if(e && e.aabb){
    const a=e.aabb; const dx=(a[3]-a[0]).toFixed(2), dy=(a[4]-a[1]).toFixed(2), dz=(a[5]-a[2]).toFixed(2);
    rows.push(["크기(m)", `${dx} × ${dy} × ${dz}`]);
  }
  $("props").innerHTML = rows.map(([k,v])=>
    `<div class="prow"><div class="pk">${k}</div><div class="pv">${v}</div></div>`).join("");
  $("propPanel").style.display="block";
  setTxt("selName", (meta&&meta.name)||id);
}
$("propClose").onclick = ()=>{ $("propPanel").style.display="none"; clearSel(); };

viewer.scene.input.on("mouseclicked", (coords)=>{
  if(measureActive) return; // 측정 모드면 무시
  const hit = viewer.scene.pick({ canvasPos: coords });
  if(hit && hit.entity){ selectEntity(hit.entity.id); }
  else { clearSel(); $("propPanel").style.display="none"; }
});

// 트리에서 클릭 → 선택+플라이
treeView.on("nodeTitleClicked", (e)=>{
  const objIds=[]; e.treeViewPlugin.withNodeTree(e.treeViewNode, n=>{ if(n.objectId) objIds.push(n.objectId); });
  if(objIds.length===1){ selectEntity(objIds[0]); viewer.cameraFlight.flyTo({ aabb: viewer.scene.getAABB(objIds) }); }
  else { viewer.cameraFlight.flyTo({ aabb: viewer.scene.getAABB(objIds) }); }
});

// ── 툴바 ──
const sel = ()=> selectedId ? [selectedId] : [];
$("btnFit").onclick   = ()=> viewer.cameraFlight.flyTo(model);
$("btnIso").onclick   = ()=>{ const s=sel(); if(!s.length) return; viewer.scene.setObjectsVisible(viewer.scene.visibleObjectIds,false); viewer.scene.setObjectsVisible(s,true); viewer.cameraFlight.flyTo({aabb:viewer.scene.getAABB(s)}); };
$("btnHide").onclick  = ()=>{ const s=sel(); if(s.length) viewer.scene.setObjectsVisible(s,false); };
$("btnShowAll").onclick=()=>{ viewer.scene.setObjectsVisible(viewer.scene.objectIds,true); viewer.scene.setObjectsXRayed(viewer.scene.xrayedObjectIds,false); };
$("btnXray").onclick  = ()=>{ const s=sel(); if(!s.length) return; viewer.scene.setObjectsXRayed(viewer.scene.objectIds,true); viewer.scene.setObjectsXRayed(s,false); };

// 단면
let spCount=0;
$("btnSection").onclick = ()=>{
  const id="sp"+(spCount++);
  sectionPlanes.createSectionPlane({ id, pos:viewer.scene.center, dir:[0,0,-1] });
  sectionPlanes.showControl(id);
  setTxt("status","단면 활성 — 핸들 드래그로 이동. '초기화'로 제거");
};
// 측정
let measureActive=false;
$("btnMeasure").onclick = ()=>{
  measureActive=!measureActive;
  if(measureActive){ measureCtrl.activate(); $("btnMeasure").classList.add("on"); setTxt("status","측정 모드 — 두 점 클릭"); }
  else { measureCtrl.deactivate(); $("btnMeasure").classList.remove("on"); setTxt("status","READY"); }
};
$("btnReset").onclick = ()=>{
  clearSel(); $("propPanel").style.display="none";
  viewer.scene.setObjectsVisible(viewer.scene.objectIds,true);
  viewer.scene.setObjectsXRayed(viewer.scene.xrayedObjectIds,false);
  sectionPlanes.clear(); measurements.clear();
  measureActive=false; measureCtrl.deactivate(); $("btnMeasure").classList.remove("on");
  viewer.cameraFlight.flyTo(model); setTxt("status","초기화됨");
};
