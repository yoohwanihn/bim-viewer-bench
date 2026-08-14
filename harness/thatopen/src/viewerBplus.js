// ThatOpen Fragments + Speckle 유사 UI/UX (MIT/MPL 라이선스 클린)
// 클릭→IFC 속성, 객체 트리, 격리/숨김/주변 투명, 단면
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import * as FRAGS from "@thatopen/fragments";
import Stats from "stats.js";

const qs = new URLSearchParams(location.search);
const DEBUG = qs.has("debug");   // ?debug → 테스트용 전역 훅(window.__bplus/__b)·FPS 위젯 노출
// ?model=A,B,C → 멀티로드(쉼표 구분). 각 모델을 .frag/.fragx로 파싱해 같은 장면에 함께 표시.
const MODEL_LIST = (qs.get("model") || "용담본댐").split(",").map(s=>s.trim()).filter(Boolean);
const modelName = MODEL_LIST[0];              // 기준(첫) 모델 — 트리·선택·단면의 대상
const EXTRA_MODELS = MODEL_LIST.slice(1);      // 함께 띄울 추가 모델들(멀티로드)
// ?fmt=frag → 외곽선 없는 순정 .frag 로드(비교용). 기본은 외곽선 포함 .fragx.
const fmtExt = qs.get("fmt")==="frag" ? "frag" : "fragx";
const fragxUrl = `./data/${encodeURIComponent(modelName)}.${fmtExt}`;
const $ = (id)=>document.getElementById(id);
const setTxt = (id,v)=>{ const e=$(id); if(e) e.textContent=v; };
setTxt("mname", modelName);
// ── 로딩 오버레이 (xeokit식): 단계 텍스트 + 진행바 ──
function setLoading(title, sub, pct){ if(title!=null) setTxt("ldTitle",title); if(sub!=null) setTxt("ldSub",sub);
  const b=$("ldBar"); if(b && pct!=null) b.style.width=Math.max(0,Math.min(100,pct))+"%"; }
function hideLoading(){ const el=$("loading"); if(el) el.classList.add("hidden"); }
function errorLoading(msg){ const el=$("loading"); if(el){ el.classList.remove("hidden"); el.classList.add("error"); } setLoading("불러오기 실패", msg, 100); }
setLoading("모델 불러오는 중…", modelName, 8);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0c1016);
const camera = new THREE.PerspectiveCamera(60, innerWidth/innerHeight, 0.1, 1e6);
const renderer = new THREE.WebGLRenderer({ antialias:true, powerPreference:"high-performance" });
renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.localClippingEnabled = true;
$("cvwrap").appendChild(renderer.domElement);
// xeokit식 조명(방향은 Scene.js 그대로, 색은 중립에 가깝게 = 보라빛 제거)
renderer.outputColorSpace = THREE.SRGBColorSpace;
// xeokit식: ambient 채움 + 방향광 2개 대비 → 흰 재질에서도 면 음영이 살도록 (blown-out 방지)
// 스톡 ThatOpen(viewerB)과 동일한 조명 → 원본 색 그대로(밝고 화사, 색 왜곡 없음)
scene.add(new THREE.AmbientLight(0xffffff, 1.2));
const d1 = new THREE.DirectionalLight(0xffffff, 2.0); d1.position.set(1, 2, 1); scene.add(d1);
const controls = new OrbitControls(camera, renderer.domElement);
let dirty = true;
let selResyncAt = 0;   // 선택 오버레이 재동기화 예약 시각(스트리밍 정착 후)
// 상호작용(선택/숨김/격리/복원/컬링) 후 update(true) 블로킹(대형=수초) 대신, 렌더 루프가 이 시각까지
// 비블로킹 update()를 반복해 변경을 정착시킨다. 메인스레드/카메라는 안 얼고 변경은 ~2s 내 완전 반영.
let updateBurstUntil = 0;
function nudge(ms){ updateBurstUntil = Math.max(updateBurstUntil, performance.now() + (ms||2200)); dirty = true; }
controls.addEventListener("change", ()=> dirty=true);

addEventListener("resize", ()=>{ camera.aspect=innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth,innerHeight); dirty=true; });

// ── Speckle SmoothOrbitControls 식 줌: 월드크기 기반 "덧셈" 줌 + Damper(임계감쇠) 이징 + zoomToCursor ──
// OrbitControls 곱셈식(radius*=scale)은 가까우면 이동량이 0으로 수렴(줌 죽음). Speckle은 월드크기 기반 덧셈이라
// 절대 안 멈추고, 모든 값을 Damper로 이징해 부드럽다. 회전/팬은 OrbitControls 유지(드래그 중엔 이징 정지·동기화).
controls.enableZoom = false;
const UP = new THREE.Vector3(0,1,0);
// Speckle/model-viewer 임계감쇠 2차 시스템
class Damper {
  constructor(decayMs=80){ this.v=0; this.f=1/Math.max(0.001,decayMs); }
  update(x, goal, dt, norm){
    if(norm===0 || (x===goal && this.v===0)) return goal;
    if(dt<0) return x;
    const dx=x-goal, iv=this.v+this.f*dx, ix=dx+dt*iv, dec=Math.exp(-this.f*dt);
    const nv=(iv-this.f*ix)*dec, acc=-this.f*(nv+iv*dec), nil=0.0002*this.f;
    if(Math.abs(nv)<nil*Math.abs(norm) && acc*dx>=0){ this.v=0; return goal; }
    this.v=nv; return goal+ix*dec;
  }
}
let zGoalR=0, zCurR=0;
const zGoalT=new THREE.Vector3(), zCurT=new THREE.Vector3();
const dampR=new Damper(90), dampTX=new Damper(90), dampTY=new Damper(90), dampTZ=new Damper(90);
let zActive=false, dragging=false, zLast=0;
function syncZoom(){ zCurR=zGoalR=camera.position.distanceTo(controls.target)||1; zCurT.copy(controls.target); zGoalT.copy(controls.target); zActive=false; }
renderer.domElement.addEventListener("pointerdown", ()=>{ dragging=true; });
addEventListener("pointerup", ()=>{ dragging=false; syncZoom(); });
const _pd=new THREE.Vector3(), _px=new THREE.Vector3(), _py=new THREE.Vector3(), _cur=new THREE.Vector3(), _dir=new THREE.Vector3();
// 핀치 줌(터치): 이징을 거치지 않고 즉시 반영.
//  휠 경로는 dragging 중 이징이 멈추도록 설계돼 있어(드래그 회전과 충돌 방지) 터치에는 맞지 않다.
//  scale>1 = 손가락 벌림 = 줌인(가까워짐)
function pinchZoom(scale){
  if(!model || !isFinite(scale) || scale<=0) return;
  const diag=sizeLen||100, minR=diag*0.00015, maxR=diag*20;
  const dir=new THREE.Vector3().subVectors(camera.position, controls.target);
  const r=dir.length()||1;
  const nr=Math.max(minR, Math.min(maxR, r/scale));
  camera.position.copy(controls.target).addScaledVector(dir.normalize(), nr);
  camera.near=Math.max(nr*0.02,0.01); camera.far=nr+diag*2.5; camera.updateProjectionMatrix();
  controls.update(); syncZoom(); dirty=true;
}
// 줌 코어(휠 전용): dz=정규화 줌량(+면 줌아웃), (cx,cy)=줌 기준 화면 좌표
function applyZoomDelta(dz, cx, cy){
  if(!model) return;
  if(!zActive) syncZoom();                                     // 이징 시작 전 현재 상태로
  const diag = sizeLen||100;
  const normR = zGoalR/diag;
  const f = Math.min(0.64, Math.max(0.16, 0.16 + 0.5*Math.min(normR,1)));   // 멀수록 크게(0.16~0.64)
  let amt = diag * f * Math.abs(dz);
  amt = Math.min(diag*0.2, Math.max(diag*0.008, amt));         // 월드의 0.8%~20% (min→멈춤방지)
  const zoomAmount = amt * Math.sign(dz);                      // dz>0=줌아웃(반경↑)
  const minR = diag*0.00015;
  const newR = zGoalR + zoomAmount;
  // zoomToCursor: 기준 지점(_cur) 계산
  const rect=renderer.domElement.getBoundingClientRect();
  const ndx=((cx-rect.left)/rect.width)*2-1, ndy=-((cy-rect.top)/rect.height)*2+1;
  camera.getWorldDirection(_pd);
  _px.copy(_pd).cross(UP).normalize(); if(_px.lengthSq()===0)_px.set(1,0,0);
  _py.crossVectors(_px,_pd);
  const w2s = Math.max(zGoalR, minR) * Math.tan(THREE.MathUtils.degToRad(camera.fov)*0.5);
  _cur.copy(zGoalT).addScaledVector(_px, ndx*w2s*(rect.width/rect.height)).addScaledVector(_py, ndy*w2s);
  if(zoomAmount < 0 && newR <= minR){
    // ★ 무한 줌(Speckle infiniteZoom): 반경은 min 유지, 피벗을 커서 지점 방향으로 계속 전진 → 절대 안 멈춤
    zGoalR = minR;
    const fx=_cur.x-camera.position.x, fy=_cur.y-camera.position.y, fz=_cur.z-camera.position.z;
    const fl=Math.hypot(fx,fy,fz)||1, adv=Math.abs(zoomAmount);
    zGoalT.set(zGoalT.x+fx/fl*adv, zGoalT.y+fy/fl*adv, zGoalT.z+fz/fl*adv);
  } else {
    zGoalR = Math.max(minR, newR);
    const lerpRatio = Math.max(-1, Math.min(1, (-zoomAmount)/zGoalR));
    zGoalT.lerp(_cur, lerpRatio);
  }
  zActive=true; dirty=true;
}
renderer.domElement.addEventListener("wheel", (e)=>{
  if(!model) return; e.preventDefault();
  const dz = (e.deltaY/60) * 0.08 * (e.deltaMode===1?18:1);    // Speckle deltaZoom
  applyZoomDelta(dz, e.clientX, e.clientY);
  flashZoomCursor(e.deltaY);   // xeokit: dollyForward=zoom-in / dollyBackward=zoom-out
}, {passive:false});
// 매 프레임 줌 이징(animate에서 호출)
function updateZoom(now){
  if(!zActive || dragging){ return; }
  const diag=sizeLen||100, dt=Math.min(now-zLast||16,50); zLast=now;
  zCurR=dampR.update(zCurR, zGoalR, dt, diag);
  zCurT.x=dampTX.update(zCurT.x, zGoalT.x, dt, diag);
  zCurT.y=dampTY.update(zCurT.y, zGoalT.y, dt, diag);
  zCurT.z=dampTZ.update(zCurT.z, zGoalT.z, dt, diag);
  _dir.subVectors(camera.position, controls.target); if(_dir.lengthSq()===0)_dir.copy(_pd).negate(); _dir.normalize();  // 현재 시선각 유지
  controls.target.copy(zCurT);
  camera.position.copy(zCurT).addScaledVector(_dir, zCurR);
  camera.near=Math.max(zCurR*0.02, 0.01); camera.far=zCurR+diag*2.5; camera.updateProjectionMatrix();
  controls.update(); dirty=true;
  if(Math.abs(zCurR-zGoalR) < diag*1e-4 && zCurT.distanceTo(zGoalT) < diag*1e-4){ zCurR=zGoalR; zCurT.copy(zGoalT); zActive=false; }
}

// ── Speckle식 팬(truck): OrbitControls 팬은 radius 비례라 깊은 줌/무한줌(radius=min) 후 먹통이 됨.
// 팬 스케일을 radius가 아닌 "월드크기 상대값(1~20% 클램프)"으로 → 어느 줌에서도 일정하게 반응.
controls.enablePan = false;
renderer.domElement.addEventListener("contextmenu", e=>e.preventDefault());
// 화면 드래그 → 카메라 트럭(팬). 우클릭 팬 및 평면도 좌드래그 팬에서 공용.
const _pr=new THREE.Vector3(), _pu=new THREE.Vector3(), _pf=new THREE.Vector3(), _pmv=new THREE.Vector3();
function panByScreen(dx,dy){
  if(!model) return;
  const diag=sizeLen||100;
  const panDist=Math.max(diag*0.05, camera.position.distanceTo(controls.target));
  const wpp=2*panDist*Math.tan(THREE.MathUtils.degToRad(camera.fov)*0.5)/renderer.domElement.clientHeight;
  camera.getWorldDirection(_pf);
  _pr.copy(_pf).cross(UP).normalize(); if(_pr.lengthSq()===0)_pr.set(1,0,0);
  _pu.crossVectors(_pr,_pf);                                  // 화면 상방
  _pmv.set(0,0,0).addScaledVector(_pr, -dx*wpp).addScaledVector(_pu, dy*wpp);   // 잡고 끄는 방향
  camera.position.add(_pmv); controls.target.add(_pmv);
  zCurT.copy(controls.target); zGoalT.copy(controls.target);  // 줌 goal 동기화
  controls.update(); dirty=true;
}
{
  let panning=false, ppx=0, ppy=0;
  renderer.domElement.addEventListener("pointerdown", (e)=>{ if(e.button===2){ panning=true; ppx=e.clientX; ppy=e.clientY; lockCursor(CURSOR.pan); } });
  addEventListener("pointerup", (e)=>{ if(e.button===2){ panning=false; unlockCursor(); } });
  renderer.domElement.addEventListener("pointermove", (e)=>{
    if(!panning) return;
    const dx=e.clientX-ppx, dy=e.clientY-ppy; ppx=e.clientX; ppy=e.clientY;
    panByScreen(dx,dy);
  });
}

const stats = new Stats(); stats.showPanel(0);
if(DEBUG){ stats.dom.style.cssText="position:absolute;left:8px;bottom:8px;z-index:5"; document.body.appendChild(stats.dom); }   // FPS 위젯은 디버그에서만

// ── .fragx의 프리컴퓨트 엣지 로드 (xeokit식: 엣지색 = 객체 표면색×0.5, 정점별) ──
// A2: 역양자화(Uint16→Float32)를 CPU 루프 대신 GPU 정점 셰이더에서 수행.
//   - 장점: 로딩 시 수백만 정점 루프 제거(메인스레드 블로킹 0), 메모리 절반(Uint16 유지)
//   - 셰이더 컴파일 실패 등 호환성 문제 시 워커 CPU 역양자화로 자동 폴백
let edgeQuant = null;   // {qmin:[x,y,z], qscale:[x,y,z]} — GPU 경로일 때만 설정
const edgeMat = new THREE.LineBasicMaterial({ color:0xffffff, vertexColors:true });   // 색은 정점 attribute에서
// 정점별 hidden 속성 → 숨긴 요소의 엣지만 제거(요소별 가시성). 두 끝점 모두 숨겨야 세그먼트가 안 그려짐.
edgeMat.onBeforeCompile = (sh)=>{
  let vs = sh.vertexShader;
  if(edgeQuant){
    // position이 양자화된 정수값 → 셰이더에서 실좌표로 복원(uQMin + position*uQScale)
    sh.uniforms.uQMin  = { value: new THREE.Vector3().fromArray(edgeQuant.qmin) };
    sh.uniforms.uQScale= { value: new THREE.Vector3().fromArray(edgeQuant.qscale) };
    vs = "uniform vec3 uQMin;\nuniform vec3 uQScale;\n" + vs.replace(
      "#include <begin_vertex>",
      "vec3 transformed = uQMin + position * uQScale;"
    );
  }
  sh.vertexShader = "attribute float aHidden;\n" + vs.replace(
    "#include <project_vertex>",
    "#include <project_vertex>\n  if(aHidden > 0.5){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }"
  );
};
// 워커 CPU 역양자화(폴백 경로): 별도 파일 없이 인라인 Blob 워커 사용 → 단일 번들 유지
function dequantInWorker(equ, qmin, qscale, vertN){
  return new Promise((resolve,reject)=>{
    const src = `self.onmessage=function(e){
      var d=e.data, q=d.equ, n=d.vertN, mn=d.qmin, sc=d.qscale;
      var out=new Float32Array(n*3);
      for(var i=0;i<n;i++){ var j=i*3;
        out[j]=mn[0]+q[j]*sc[0]; out[j+1]=mn[1]+q[j+1]*sc[1]; out[j+2]=mn[2]+q[j+2]*sc[2]; }
      self.postMessage({out:out},[out.buffer]);
    };`;
    let url;
    try{
      url = URL.createObjectURL(new Blob([src],{type:"text/javascript"}));
      const w = new Worker(url);
      w.onmessage = (e)=>{ w.terminate(); URL.revokeObjectURL(url); resolve(e.data.out); };
      w.onerror = (e)=>{ w.terminate(); URL.revokeObjectURL(url); reject(e); };
      w.postMessage({equ, qmin, qscale, vertN}, [equ.buffer]);   // Transferable — 복사 없음
    }catch(err){ if(url) URL.revokeObjectURL(url); reject(err); }
  });
}
// 워커 사용 불가 시 최후 폴백(동기 CPU)
function dequantSync(equ, qmin, qscale, vertN){
  const out=new Float32Array(vertN*3);
  for(let i=0;i<vertN;i++){ const j=i*3;
    out[j]=qmin[0]+equ[j]*qscale[0]; out[j+1]=qmin[1]+equ[j+1]*qscale[1]; out[j+2]=qmin[2]+equ[j+2]*qscale[2]; }
  return out;
}
let edgeGroup = null, edgeHidden=null, edgeHiddenAttr=null, edgePosAttr=null;
let modelOrigin = null;   // fragx origin(IFC 절대 bbox 중심) — 좌표 측정용
const edgeRangeMap = new Map();   // localId(=expressID) → {start, count} (정점 단위)
// 멀티모델: 각 모델의 엣지 상태를 등록(외곽선 숨김·격리·가시성을 모델별로)
const edgeStates = new Map();      // fragmentsModel → {group, hidden:Uint8, hiddenAttr, rangeMap, posAttr}
function allEdgeGroups(){ return [...edgeStates.values()].map(s=>s.group).filter(Boolean); }
// edgeData: Float32Array(실좌표, CPU 경로) 또는 Uint16Array(양자화, GPU 경로 — edgeQuant 설정 필요)
function loadEdges(edgeData, origin, edgeCol, edgeRanges){
  const g = new THREE.BufferGeometry();
  const quantized = edgeQuant && (edgeData instanceof Uint16Array);
  edgePosAttr = new THREE.BufferAttribute(edgeData, 3);
  g.setAttribute("position", edgePosAttr);
  if(edgeCol) g.setAttribute("color", new THREE.BufferAttribute(edgeCol, 3, true));   // Uint8 정규화 RGB
  const vertN = edgeData.length/3;
  if(quantized){
    // position이 양자화값이라 three.js 자동 bounds가 틀림 → 실좌표 기준으로 수동 지정(프러스텀/레이캐스트 정확도)
    const mn=edgeQuant.qmin, sc=edgeQuant.qscale, MAXQ=65535;
    const bb=new THREE.Box3(new THREE.Vector3(mn[0],mn[1],mn[2]),
      new THREE.Vector3(mn[0]+MAXQ*sc[0], mn[1]+MAXQ*sc[1], mn[2]+MAXQ*sc[2]));
    g.boundingBox=bb; g.boundingSphere=bb.getBoundingSphere(new THREE.Sphere());
  }
  edgeHidden = new Uint8Array(vertN);   // 0=표시, 1=숨김
  edgeHiddenAttr = new THREE.BufferAttribute(edgeHidden, 1);
  g.setAttribute("aHidden", edgeHiddenAttr);
  edgeRangeMap.clear();
  if(edgeRanges){ for(let i=0;i<edgeRanges.length;i+=3){ edgeRangeMap.set(edgeRanges[i], {start:edgeRanges[i+1], count:edgeRanges[i+2]}); } }
  const ls = new THREE.LineSegments(g, edgeMat);
  // 엣지는 IFC 절대좌표(origin 상대)로 저장됐으나 fragments는 모델을 원점 근처로 재중심함.
  // 치수·축이 동일(순수 평행이동)하므로 엣지 bbox 중심(origin)을 모델 bbox 중심(center)에 맞춤.
  ls.position.copy(center);
  ls.renderOrder = 2; ls.frustumCulled = false;
  edgeGroup = new THREE.Group(); edgeGroup.add(ls); scene.add(edgeGroup);
  edgeStates.set(model, {group:edgeGroup, hidden:edgeHidden, hiddenAttr:edgeHiddenAttr, rangeMap:edgeRangeMap, posAttr:edgePosAttr});  // primary 등록
  whitenAndOffset();   // 로드 직후 1회 (이후 animate가 throttle로 보정)
  // 디버그 훅(테스트용, ?debug 일 때만 노출)
  if(DEBUG) window.__bplus = {
    ranges: edgeRangeMap,
    hiddenCount: ()=>{ let n=0; for(let i=0;i<edgeHidden.length;i++) if(edgeHidden[i]) n++; return n; },
    hideElem: (id)=>setElemsEdgeHidden([id], true),
    showAll: ()=>showAllEdges(),
    firstId: ()=>edgeRangeMap.keys().next().value,
    getSel: ()=>selectedIds.slice(),
    clearSel: ()=>clearSel(),
    selectIds: (ids)=>applySelection(ids.slice(), ids[ids.length-1]),   // 테스트용 id 직접 선택
    selOverlayCount: ()=>selOverlayGroup.children.length,
    // 오버레이가 실제로 그리는 삼각형수(그룹 합) vs 공유 타일 전체 삼각형수 — 오버드로우 회귀 검증용
    selOverlayTris: ()=>{ let g=0,w=0; for(const om of selOverlayGroup.children){ for(const gr of om.geometry.groups) g+=gr.count/3; w+=(om.geometry.index?om.geometry.index.count:0)/3; } return {groupTris:g, wholeTilesTris:w}; },
    boxSelect: (x0,y0,x1,y1)=>boxSelect(x0,y0,x1,y1),
    pick: (x,y,toggle)=>pickAt(x,y,toggle),
    edgeVisible: ()=> edgeGroup? edgeGroup.visible : null,
    mode: ()=> viewMode,
    setMode: (m)=>setViewMode(m),
    objVisible: ()=> model? model.object.visible : null,
    rinfo: ()=>({ programs: renderer.info.programs?renderer.info.programs.length:-1, geom: renderer.info.memory.geometries, tex: renderer.info.memory.textures }),
    btnState: ()=>({ xray:$("btnXray").classList.contains("on"), wire:$("btnWire").classList.contains("on") }),
    measState: ()=>({ type:measType, pending:measPending.length, done:measurements.length, labels:measLabels.length, lastLabel: measLabels.length? measLabels[measLabels.length-1].el.textContent : null }),
    setMeasType: (t)=>selectMeasType(t),
    measAt: (x,y)=>measureClick(x,y),
    finishArea: ()=>finalizeArea(),
    clearMeas: ()=>clearAllMeasure(),
    zoomSel: ()=>flyToSelected(),
    camTarget: ()=>[+controls.target.x.toFixed(1),+controls.target.y.toFixed(1),+controls.target.z.toFixed(1)],
    camPos: ()=>[+camera.position.x.toFixed(1),+camera.position.y.toFixed(1),+camera.position.z.toFixed(1)],
    surfOpacity: ()=>{ const out=[]; model.object.traverse(o=>{ if(o.isMesh){ const ms=Array.isArray(o.material)?o.material:[o.material]; for(const m of ms) if(m&&out.length<4) out.push(+m.opacity.toFixed(2)); } }); return out; },
    edgeSample: ()=>{ const r=edgeRangeMap.values().next().value; if(!r||!edgePosAttr) return null; const i=r.start*3, a=edgePosAttr.array;
      if(edgeQuant){ const {qmin,qscale}=edgeQuant; return [+(qmin[0]+a[i]*qscale[0]).toFixed(1),+(qmin[1]+a[i+1]*qscale[1]).toFixed(1),+(qmin[2]+a[i+2]*qscale[2]).toFixed(1)]; }
      return [+a[i].toFixed(1),+a[i+1].toFixed(1),+a[i+2].toFixed(1)]; },
    edgePath: ()=>({ gpu: !!edgeQuant, type: edgePosAttr? edgePosAttr.array.constructor.name : null,
      bytes: edgePosAttr? edgePosAttr.array.byteLength : 0, verts: edgePosAttr? edgePosAttr.count : 0 }),
    forceEdgeFallback: async()=>{ if(!window.__pendingEdges) return null;
      await edgeFallbackToCPU(window.__pendingEdges); return window.__bplus.edgePath(); },
    pickProfile: async(x,y)=>{   // 선택 경로 단계별 소요(ms) 분해
      const rect=dom.getBoundingClientRect(); const mouse=new THREE.Vector2(x-rect.left, y-rect.top);
      let t=performance.now(); let hit=null; try{ hit=await model.raycast({camera,mouse,dom}); }catch{}
      const ray=Math.round(performance.now()-t); const id=hit?hit.localId:null;
      if(id==null) return {ray, id:null};
      t=performance.now(); try{ await model.resetColor(selectedIds); }catch{} const reset=Math.round(performance.now()-t);
      t=performance.now(); try{ await model.setColor([id], SEL); }catch{} const color=Math.round(performance.now()-t);
      t=performance.now(); await fragments.update(true); const upd=Math.round(performance.now()-t);
      t=performance.now(); try{ await fetchRows(id); }catch{} const props=Math.round(performance.now()-t);
      return {ray, reset, color, upd, props, id};
    },
    boxProfile: async(x0,y0,x1,y1)=>{   // 박스선택 경로 분해(ms)
      const rect=dom.getBoundingClientRect();
      const tl=new THREE.Vector2(Math.min(x0,x1)-rect.left, Math.min(y0,y1)-rect.top);
      const br=new THREE.Vector2(Math.max(x0,x1)-rect.left, Math.max(y0,y1)-rect.top);
      let t=performance.now(); let ids=[]; try{ const res=await model.rectangleRaycast({camera,dom,topLeft:tl,bottomRight:br,fullyIncluded:false}); ids=(res&&res.localIds)||[]; }catch{}
      const rayMs=Math.round(performance.now()-t);
      t=performance.now(); try{ await model.setColor(ids, SEL); }catch{} const colMs=Math.round(performance.now()-t);
      t=performance.now(); await fragments.update(); const updMs=Math.round(performance.now()-t);
      return {count:ids.length, rayMs, colMs, updMs};
    },
    setSection: (style)=>{ if(style===false||style===null) return deactivateSection(); openSecPanel(); return activateSection(style===true?"plane":style); },
    secStyle: ()=>secStyle,
    secInfo: ()=>({ active:secStyle!==null, style:secStyle, clipCount:(edgeMat&&edgeMat.clippingPlanes)?edgeMat.clippingPlanes.length:0,
      gizmo: !!(secObbTCtl&&secObbRCtl),
      obbCenter: secObb?[+secObb.center.x.toFixed(1),+secObb.center.y.toFixed(1),+secObb.center.z.toFixed(1)]:null,
      obbHalf: secObb?[+secObb.half.x.toFixed(1),+secObb.half.y.toFixed(1),+secObb.half.z.toFixed(1)]:null,
      obbQuat: secObb?[+secObb.quat.x.toFixed(3),+secObb.quat.y.toFixed(3),+secObb.quat.z.toFixed(3),+secObb.quat.w.toFixed(3)]:null,
      planeN0: (secStyle==="plane")?[+secObbPlanes[0].normal.x.toFixed(3),+secObbPlanes[0].normal.y.toFixed(3),+secObbPlanes[0].normal.z.toFixed(3)]:null,
      pos: secObb?[+secObb.center.x.toFixed(1),+secObb.center.y.toFixed(1),+secObb.center.z.toFixed(1)]:null }),
    secObbRotate: (rx,ry,rz)=>{ if(!secObb) return null; const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz)); secObb.quat.multiply(q); secObbAnchor.quaternion.copy(secObb.quat); updateObbPlanes(); updateObbVisual(); return window.__bplus.secInfo(); },
    secObbMove: (dx,dy,dz)=>{ if(!secObb) return null; secObb.center.add(new THREE.Vector3(dx,dy,dz)); secObbAnchor.position.copy(secObb.center); updateObbPlanes(); updateObbVisual(); return window.__bplus.secInfo(); },
    secObbResize: (axis,side,delta)=>{ if(!secObb) return null; const li=axis==='x'?0:axis==='y'?1:2; const u=new THREE.Vector3(li===0?1:0,li===1?1:0,li===2?1:0).applyQuaternion(secObb.quat); secObb.half[axis]+=delta*0.5; secObb.center.addScaledVector(u, side*delta*0.5); updateObbPlanes(); updateObbVisual(); return window.__bplus.secInfo(); },
    secCenterScreen: ()=>{ const o=secObbAnchor; if(!o) return null; const v=o.position.clone().project(camera); const rect=dom.getBoundingClientRect(); return [rect.left+(v.x*0.5+0.5)*dom.clientWidth, rect.top+(-v.y*0.5+0.5)*dom.clientHeight]; },
    flyToView: (label)=>{ const f=FACES.find(f=>f.label===label); if(f) flyToView(f.dir.clone()); return !!f; },
    camDir: ()=>{ const d=new THREE.Vector3().subVectors(camera.position, controls.target).normalize(); return [+d.x.toFixed(3),+d.y.toFixed(3),+d.z.toFixed(3)]; },
    camTweening: ()=> camTween!==null,
    viewCubeRect: ()=>{ const el=$("viewcube"); if(!el) return null; const r=el.getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height,cx:r.left+r.width/2,cy:r.top+r.height/2}; },
    secAxes: ()=>({ t:secObbTCtl?secObbTCtl.axis:null, r:secObbRCtl?secObbRCtl.axis:null }),
    secObbFaceAt: (x,y)=> pickObbFace(x,y),
    planLevels: async()=> (await loadPlanLevels()).map(l=>({name:l.name,elev:l.elev})),
    planSelect: (i)=>{ planCurIdx=i; applyPlanCut(); return window.__bplus.planInfo(); },
    planSetHeadroom: (h)=>{ planHeadroom=h; if(secStyle==="plan") applyPlanCut(false); return window.__bplus.planInfo(); },
    planInfo: ()=>({ style:secStyle, idx:planCurIdx, headroom:planHeadroom, levelCount:planLevelsCache?planLevelsCache.length:0,
      cutY: secPlanPlane?+secPlanPlane.constant.toFixed(2):null, clipCount:(edgeMat&&edgeMat.clippingPlanes)?edgeMat.clippingPlanes.length:0,
      curLevel: (planLevelsCache&&planLevelsCache[planCurIdx])?planLevelsCache[planCurIdx]:null, offY:+planVerticalOffset().toFixed(2),
      grid:!!planGrid, rotateEnabled:controls.enableRotate, viewcubeHidden: $("viewcube")?$("viewcube").style.display==="none":null }),
    planPan: (dx,dy)=>{ panByScreen(dx,dy); return [+controls.target.x.toFixed(1),+controls.target.y.toFixed(1),+controls.target.z.toFixed(1)]; },
    camUp: ()=>[+camera.up.x.toFixed(2),+camera.up.y.toFixed(2),+camera.up.z.toFixed(2)],
    filterDbg: ()=>({ hidden:anyHiddenCount(), iso:isoActive, isoKeep:isoKeepIds.length, xray:xrayOn, wire:wireOn, uiMode, active:filtersActive(), btnShow:$("btnFilterReset")?$("btnFilterReset").classList.contains("show"):null }),
    modelStates: ()=> allModels().map((md,i)=>({ name:[modelName,...EXTRA_MODELS][i]||("모델"+i), objVisible:md.object.visible, edgeVisible:(edgeStates.get(md)?.group?.visible)??null })),
    hiddenByModel: ()=> allModels().map((md,i)=>({ name:[modelName,...EXTRA_MODELS][i]||("모델"+i), hidden:hiddenOf(md).size })),
    selModelsCount: ()=> selById.size,
    selCounts: ()=> [...selById.values()].map(a=>a.length),
    clickHide: ()=>$("btnHide").click(),
    clickIso: ()=>$("btnIso").click(),
    cursorState: ()=>({ cur:dom.style.cursor||"", lock:cursorLock, idle:idleCursor(), meas:!!measType, shift:shiftHeld, sec:secStyle }),
    searchState: ()=>({ indexing:searchIndexing, done:searchIndexDone, total:searchIndex.length, named:indexedCount(),
      term:treeSearchTerm, results:$("treeResults")?$("treeResults").querySelectorAll(".trow").length:0,
      treeVisible:$("tree")?$("tree").style.display!=="none":null, info:$("treeSearchInfo")?$("treeSearchInfo").textContent:null }),
    doSearch: (q)=>{ const inp=$("treeSearch"); inp.value=q; runTreeSearch(q); return window.__bplus.searchState(); },
    propSearch: (q)=>{ const inp=$("propSearch"); inp.value=q; propSearchTerm=q; applyPropSearch();
      const box=$("props");
      return { term:q, filtering:box.classList.contains("filtering"),
        hits:box.querySelectorAll(".prow.hit").length, totalRows:box.querySelectorAll(".prow").length,
        visibleRows:[...box.querySelectorAll(".prow")].filter(r=>getComputedStyle(r).display!=="none").length,
        groupsHidden:box.querySelectorAll(".pgroup.nohit").length, marks:box.querySelectorAll("mark").length,
        noHit:$("propNoHit")?$("propNoHit").classList.contains("on"):null,
        searchVisible:$("propSearchWrap").classList.contains("show") }; },
    measTexts: ()=> measLabels.map(L=>L.el.textContent),
    lastMeasPts: ()=>{ const r=measurements[measurements.length-1]; if(!r) return null; return r._pts||null; },
    dotInfo: ()=>{ const out=[]; const H=Math.max(dom.clientHeight,1), fov=THREE.MathUtils.degToRad(camera.fov||50);
      measGroup.traverse(o=>{ if(o.isMesh){ const dist=camera.position.distanceTo(o.position); const worldR=o.scale.x;
        const screenR = worldR/(2*dist*Math.tan(fov*0.5))*H; out.push({ scale:+worldR.toFixed(3), dist:+dist.toFixed(1), screenPx:+screenR.toFixed(2) }); } });
      return { count:out.length, dots:out.slice(0,4) }; },
    sceneCount: ()=>scene.children.length,
    secTabDbg: ()=>({ style:secStyle, open:secOpen, clip:(edgeMat&&edgeMat.clippingPlanes)?edgeMat.clippingPlanes.length:0,
      obbGizmo:!!(secObbTCtl&&secObbRCtl), grid:!!planGrid, rotate:controls.enableRotate,
      vcHidden: $("viewcube")?$("viewcube").style.display==="none":null, panelHidden:$("secPanel")?$("secPanel").classList.contains("hidden"):null,
      geom:renderer.info.memory.geometries, sceneN:scene.children.length }),
    nonBgPixels: ()=>{ renderer.render(scene,camera); const gl=renderer.getContext(); const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight; const px=new Uint8Array(w*h*4); gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,px); let n=0; for(let i=0;i<px.length;i+=4){ if(Math.abs(px[i]-15)>10||Math.abs(px[i+1]-19)>10||Math.abs(px[i+2]-25)>10) n++; } return n; },
    matInfo: ()=>{ const o={ shader:0, lambert:0, other:0, withClip:0, shaderClipSupport:0, shaderNoSupport:0 };
      if(model) model.object.traverse(n=>{ if(n.isMesh){ const ms=Array.isArray(n.material)?n.material:[n.material];
        for(const m of ms){ if(!m) continue;
          if(m.isShaderMaterial){ o.shader++; const fs=(m.fragmentShader||""); if(/clipping_planes_fragment|NUM_CLIPPING_PLANES/.test(fs)) o.shaderClipSupport++; else o.shaderNoSupport++; }
          else if(m.type==="MeshLambertMaterial") o.lambert++; else o.other++;
          if(m.clippingPlanes&&m.clippingPlanes.length) o.withClip++;
        } } });
      return o; },
  };
}

// 표면은 원본 IFC 색상 유지. 여기서는 엣지가 표면 위로 오도록 polygonOffset만 적용.
// (fragments가 LOD 스트리밍 때 재질을 새로 만들 수 있으므로 새 재질에도 offset 세팅)
function whitenAndOffset(){
  if(!model) return;
  model.object.traverse(o=>{ if(o.isMesh){
    const ms=Array.isArray(o.material)?o.material:[o.material];
    for(const m of ms){ if(!m) continue;
      if(!m.polygonOffset){ m.polygonOffset=true; m.polygonOffsetFactor=1.0; m.polygonOffsetUnits=1.0; }
    }
  } });
}


const SEL = { r:0.10, g:0.75, b:1.0, a:1.0 };
// ── 선택 오버레이(GPU 고속 선택) ───────────────────────────────────────────
// 라이브러리 내부 개선: setColor(per-item, 대형=수초·8.7s) 대신 getItemDrawChunks(≈11ms)로
// 선택 항목이 속한 타일의 인덱스 청크만 뽑아, 타일 지오메트리(position/index)를 "공유"하는
// 얇은 오버레이 메시로 파란색만 덧그린다. 비용 O(타일수) → 선택 개수 무관 즉시 반영.
// 타일 지오메트리는 스트리밍 중에도 폐기되지 않고 재사용됨(probe 확인: same=55,gone=0)이라
// 공유 참조가 안전하며 dispose 하지 않는다(공유 버퍼를 해제하면 원본 렌더가 깨짐).
const selOverlayGroup = new THREE.Group(); selOverlayGroup.matrixAutoUpdate = false; selOverlayGroup.renderOrder = 4; scene.add(selOverlayGroup);
const selOverlayMat = new THREE.MeshBasicMaterial({
  color: new THREE.Color().setRGB(SEL.r, SEL.g, SEL.b, THREE.SRGBColorSpace),
  depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
});
let selOverlayGen = 0;
function clearSelOverlay(){ ++selOverlayGen; selOverlayGroup.clear(); }   // gen++로 진행 중 재빌드 무효화. 공유 버퍼라 dispose 금지
async function rebuildSelOverlay(){
  const gen = ++selOverlayGen;
  if(!selById.size){ clearSelOverlay(); dirty = true; return; }
  const built = [];
  for(const [md, ids] of selById){
    if(!ids || !ids.length) continue;
    if(md.object.visible === false) continue;             // 격리로 통째 숨긴 모델은 오버레이도 숨김
    let chunks = null;
    try{ chunks = await md.getItemDrawChunks(ids); }catch{}
    if(gen !== selOverlayGen) return;                    // 더 새로운 재빌드가 시작됨 → 폐기
    if(!chunks || !chunks.length) continue;
    const tileMesh = new Map();
    md.object.traverse(o=>{ if(o.isMesh && o.userData && o.userData.tileId!=null) tileMesh.set(o.userData.tileId, o); });
    for(const c of chunks){
      const tm = tileMesh.get(c.tileId);
      if(!tm || !tm.geometry || !tm.geometry.attributes.position) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", tm.geometry.attributes.position);   // 공유(복사 없음)
      if(tm.geometry.index) g.setIndex(tm.geometry.index);           // 공유
      // 타일 position은 GPU 전용(.array=undefined)이라 three가 boundingSphere를 못 구함 → 미리 무한구 지정해 계산 차단
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
      for(let i=0;i<c.position.length;i++) g.addGroup(c.position[i], c.size[i], 0);  // 선택 범위만 그림
      // ★ 재질을 "배열"로 줘야 three가 geometry.groups를 존중해 그룹 범위만 그림.
      //   단일 재질이면 groups 무시하고 인덱스 전체(=타일 내 모든 객체)를 그려 오버드로우됨.
      const om = new THREE.Mesh(g, [selOverlayMat]);
      tm.updateWorldMatrix(true, false);
      om.matrixAutoUpdate = false; om.matrix.copy(tm.matrixWorld);   // 그룹이 항등이라 matrix=worldMatrix
      om.frustumCulled = false; om.renderOrder = 4;
      built.push(om);
    }
  }
  if(gen !== selOverlayGen){ return; }
  clearSelOverlay();
  for(const om of built) selOverlayGroup.add(om);
  selOverlayGroup.updateMatrixWorld(true);
  dirty = true;
}
// 단면 자르기: 회전형(OBB, Speckle SectionTool 방식) / 평면도(층 수평 단면) — 선택 패널로 전환
let secStyle=null;                 // null | "plane"(회전형 OBB) | "plan"(평면도)
let secClipPlanes=[];              // 현재 활성 클리핑 평면(모델 재질에 적용)
// 평면도(bimcamel/bimlyte식): 층 표고에서 수평 단면 + TOP 뷰 + 2D 그리드 + 팬전용(회전 잠금)
let secPlanPlane=null, planLevelsCache=null, planCurIdx=0, planHeadroom=1.2;
let planGrid=null, planLastX=0, planLastY=0;
// 평면컷 대상 모델(멀티로드: 한 모델만 컷, 나머지 숨김) + 모델별 origin
let secModel=null, secHiddenModels=[];
const modelOriginMap=new Map();     // model → fragx origin [x,y,z]
function secBoxOf(){ const md=secModel||model; return (md&&md.box)?md.box:(box||new THREE.Box3()); }
function originOf(md){ return modelOriginMap.get(md||model) || modelOrigin; }
function edgeMatOf(md){ const s=edgeStates.get(md||model); const ls=s&&s.group&&s.group.children[0]; return (ls&&ls.material)||edgeMat; }
// 신버전(회전형): Speckle 새 SectionTool 방식 — OBB(center/half/quat) + 이동·회전 기즈모 + 면 리사이즈
let secObb=null, secObbAnchor=null, secObbTCtl=null, secObbRCtl=null, secObbBox=null, secObbHit=null, secObbFaceDrag=null;
const OBB_LOCAL_PLANES=[
  new THREE.Plane(new THREE.Vector3( 1,0,0),0.5), new THREE.Plane(new THREE.Vector3(-1,0,0),0.5),
  new THREE.Plane(new THREE.Vector3(0, 1,0),0.5), new THREE.Plane(new THREE.Vector3(0,-1,0),0.5),
  new THREE.Plane(new THREE.Vector3(0,0, 1),0.5), new THREE.Plane(new THREE.Vector3(0,0,-1),0.5),
];
const secObbPlanes=[new THREE.Plane(),new THREE.Plane(),new THREE.Plane(),new THREE.Plane(),new THREE.Plane(),new THREE.Plane()];
const secRay=new THREE.Raycaster();

let fragments, model, box, center, sizeLen;
// 워커 자체 호스팅: getWorker()의 unpkg CDN fetch를 쓰지 않는다(폐쇄망 실패·보안성 반려·외부 의존 방지).
// node sync-worker.mjs로 라이브러리와 버전 일치하는 워커를 web/에 복사해 같은 오리진에서 서빙.
const workerURL = new URL("./fragments-worker.mjs", import.meta.url).href;
fragments = new FRAGS.FragmentsModels(workerURL);
// IFC 원본 좌표 그대로 로드 — 첫 모델 기준 원점 재중심(autoCoordinate) 끔.
try{ fragments.settings.autoCoordinate = false; }catch{}

// 실제 다운로드 진행률(스트리밍): 받은 바이트/전체 크기를 표시. 전체 크기를 모르면 받은 양만 표기.
//  진행바는 다운로드 구간을 0~55%로 매핑(이후 파싱·스트리밍 단계가 나머지).
async function fetchWithProgress(url){
  const res = await fetch(url);
  if(!res.ok) throw new Error(`모델 로드 실패: HTTP ${res.status} ${res.statusText} — "${modelName}" 파일을 확인하세요`);
  // 압축 전송 시 Content-Length는 압축 크기 → 원본 크기 힌트가 있으면 우선 사용
  const totalHdr = +(res.headers.get("x-uncompressed-length") || res.headers.get("content-length") || 0);
  const mb=(b)=>(b/1048576).toFixed(1);
  if(!res.body || !res.body.getReader){ const buf=await res.arrayBuffer(); return buf; }   // 폴백
  const reader=res.body.getReader(); const chunks=[]; let got=0, lastUi=0;
  for(;;){
    const {done, value} = await reader.read();
    if(done) break;
    chunks.push(value); got += value.length;
    const now=performance.now();
    if(now-lastUi > 80){   // UI 갱신 throttle
      lastUi=now;
      const pct = totalHdr ? Math.min(55, (got/totalHdr)*55) : Math.min(50, got/1048576*2);
      setLoading(null, totalHdr ? `${modelName} · ${mb(got)} / ${mb(totalHdr)} MB` : `${modelName} · ${mb(got)} MB`, pct);
    }
  }
  // 청크 합치기
  const out=new Uint8Array(got); let off=0; for(const c of chunks){ out.set(c, off); off+=c.length; }
  return out.buffer;
}
async function main(){
  const t0=performance.now();
  const T={};   // 단계별 타이밍(ms) — 콘솔·window.__bplus.timings 노출
  setLoading("모델 다운로드 중…", modelName, 5);
  const raw = await fetchWithProgress(fragxUrl);
  T.download = performance.now()-t0;   // 전송 + 브라우저 자동 압축해제(br→원본)
  if(raw.byteLength < 8) throw new Error(`모델 파일이 비었거나 손상됨: "${modelName}" (${raw.byteLength} bytes)`);
  const sizeMB=(raw.byteLength/1048576).toFixed(1)+"MB";
  setTxt("size",sizeMB); setLoading("지오메트리 파싱 중…", `${modelName} · ${sizeMB}`, 60);
  // .fragx 파싱: [FRGX][ver][origin f64×3][fragLen][edgeLen][frag][edge f32]
  const dv = new DataView(raw);
  const magic = String.fromCharCode(dv.getUint8(0),dv.getUint8(1),dv.getUint8(2),dv.getUint8(3));
  let buf, edgeF32=null, edgeCol=null, edgeRanges=null, origin=[0,0,0], fragIsRaw=false;   // ver5=frag를 raw로 저장(워커 pako.inflate 제거)
  if(magic==="FRGX"){
    const ver=dv.getUint32(4,true);
    const ox=dv.getFloat64(8,true), oy=dv.getFloat64(16,true), oz=dv.getFloat64(24,true);
    origin=[ox,oy,oz];
    if(ver>=3){
      // ver3+: Uint16 양자화 엣지 + qmin/qscale (헤더 64B). ver4는 뒤에 요소별 범위 테이블 추가.
      // ver5: frag를 압축해제(raw)로 저장 → 로드 시 raw:true로 워커의 pako.inflate 생략.
      fragIsRaw = (ver>=5);
      const fragLen=dv.getUint32(32,true), vertN=dv.getUint32(36,true);
      const qmnx=dv.getFloat32(40,true), qmny=dv.getFloat32(44,true), qmnz=dv.getFloat32(48,true);
      const qsx=dv.getFloat32(52,true), qsy=dv.getFloat32(56,true), qsz=dv.getFloat32(60,true);
      const base=64;
      buf = raw.slice(base, base+fragLen);
      const equ = new Uint16Array(raw.slice(base+fragLen, base+fragLen+vertN*6));
      // A2: CPU 역양자화 루프 제거 — 양자화 데이터를 그대로 GPU에 올리고 셰이더에서 복원
      edgeQuant = { qmin:[qmnx,qmny,qmnz], qscale:[qsx,qsy,qsz] };
      edgeF32 = equ;   // Uint16 그대로(메모리 절반). 셰이더 실패 시 아래에서 워커 폴백으로 대체됨
      const colOff = base+fragLen+vertN*6;
      edgeCol = new Uint8Array(raw.slice(colOff, colOff+vertN*3));
      if(ver>=4){
        // ver4: [u32 rangeCount][ranges u32×3: expressID, vertStart, vertCount] — 요소별 엣지 숨기기용
        const rOff = colOff+vertN*3;
        const rc = dv.getUint32(rOff, true);
        edgeRanges = new Uint32Array(raw.slice(rOff+4, rOff+4+rc*12));
      }
    } else {
      // ver1/2: Float32 엣지 (하위호환)
      const fragLen=dv.getUint32(32,true), edgeLen=dv.getUint32(36,true), base=40;
      buf = raw.slice(base, base+fragLen);
      edgeF32 = new Float32Array(raw.slice(base+fragLen, base+fragLen+edgeLen));
      if(ver>=2){ const colLen=edgeLen/4; edgeCol = new Uint8Array(raw.slice(base+fragLen+edgeLen, base+fragLen+edgeLen+colLen)); }
    }
  } else { buf = raw; }  // 폴백: 순수 .frag
  T.parse = performance.now()-t0-T.download;   // .fragx 헤더 파싱 + 엣지/색 배열 분리(slice)
  setLoading("장면 구성 중…", null, 72);
  let tm=performance.now();
  model = await fragments.load(buf, { modelId: modelName, raw: fragIsRaw });   // ver5=raw(pako.inflate 생략)
  T.fragLoad = performance.now()-tm;           // fragments.load(지오메트리 디코드/장면 구성)
  window.__pendingEdges = edgeF32 ? {edgeF32, edgeCol, edgeRanges, origin} : null;
  model.useCamera(camera);
  scene.add(model.object);
  setLoading("지오메트리 스트리밍 중…", null, 82);
  tm=performance.now();
  await fragments.update(true);
  T.gpuUpdate = performance.now()-tm;          // fragments.update(지오메트리 GPU 업로드)
  { const ld=(performance.now()-t0).toFixed(0)+"ms"; setTxt("load",ld); setTxt("load2",ld); }

  box = model.box || new THREE.Box3().setFromObject(model.object);
  center = box.getCenter(new THREE.Vector3());
  sizeLen = box.getSize(new THREE.Vector3()).length() || 100;
  fitAll();

  // 외곽선: 모델과 "동시에" 표시(지연 안 함) — first-paint 전에 처리해 팝인 없음
  let tm2=performance.now();
  if(window.__pendingEdges){
    const pe = window.__pendingEdges; modelOrigin = pe.origin; modelOriginMap.set(model, pe.origin);
    loadEdges(pe.edgeF32, pe.origin, pe.edgeCol, pe.edgeRanges);
    // A2 안전장치: GPU 역양자화 셰이더가 실제로 컴파일되는지 확인 → 실패 시 워커 CPU 역양자화로 폴백
    if(edgeQuant && (pe.edgeF32 instanceof Uint16Array)) await verifyEdgeShader(pe);
  }
  T.edges = performance.now()-tm2;             // 외곽선 GPU 업로드(엣지 정점 수만큼)
  T.tree = 0;                                   // 객체수·트리는 화면 표시 후 백그라운드(deferPostLoad) → first-paint 앞당김
  T.total = performance.now()-t0;
  // ── 단계별 타이밍 콘솔 출력(F12) + window.__bplus.timings ──
  window.__loadTimings = T;
  const fm=(v)=>Math.round(v)+"ms";
  const pct=(v)=>(v/T.total*100).toFixed(0)+"%";
  console.log(`%c[로딩 단계별 타이밍] 총 ${fm(T.total)}  ·  ${modelName} (전송 ${sizeMB})`,"font-weight:bold;color:#5b8cff");
  console.table({
    "① 다운로드+해제": {ms:fm(T.download), 비중:pct(T.download)},
    "② 파싱(slice)":    {ms:fm(T.parse),    비중:pct(T.parse)},
    "③ 장면구성(load)": {ms:fm(T.fragLoad), 비중:pct(T.fragLoad)},
    "④ GPU업로드(update)":{ms:fm(T.gpuUpdate),비중:pct(T.gpuUpdate)},
    "⑤ 트리구성":       {ms:fm(T.tree),     비중:pct(T.tree)},
    "⑥ 외곽선(edges)":  {ms:fm(T.edges),    비중:pct(T.edges)},
  });
  if(EXTRA_MODELS.length){ await loadExtraModels(EXTRA_MODELS, T); }   // 멀티로드: 추가 모델 함께 표시(지오메트리+외곽선)
  setLoading("완료", null, 100); hideLoading();   // ← 첫 화면: 모델+외곽선 (트리 없이 먼저 표시)
  if(!EXTRA_MODELS.length) setTxt("status","READY — 클릭 선택 · Shift+클릭/드래그 다중 선택");
  setTimeout(deferPostLoad, 0);   // 표시 후 다음 틱에 트리·객체수·검색인덱스 구성(백그라운드)
}
// 화면 표시 후 백그라운드: 트리 구성 + 객체수(전 모델 합산) + 검색인덱스(buildTree 내부에서 배치)
async function deferPostLoad(){
  const tm=performance.now();
  await buildTree();
  try{ let n=0; for(const md of allModels()){ const ids=await md.getLocalIds(); n+=(ids?.length||0); } setTxt("nobj", n.toLocaleString()); }catch{}
  if(window.__loadTimings){ window.__loadTimings.treeDeferred = Math.round(performance.now()-tm); }
}
// ── 멀티로드: 추가 모델을 같은 FragmentsModels에 로드 ─────────────────────────
//  autoCoordinate=true(기본)라 첫(기준) 모델의 좌표를 기준으로 나머지가 상대 배치됨
//  → 각 모델의 "원본 절대좌표 상 실제 상대위치"가 보존되며(왜곡 없음), 전역만 원점 근처로 재중심(정밀도 유지).
//  기존 단일 경로는 건드리지 않고, 추가 모델은 각자 독립 엣지 머티리얼로 덧붙인다.
const extraModels = [];   // {name, model, box, edgeGroup, ms}
function makeEdgeMaterialFor(qmin, qscale){
  const mat = new THREE.LineBasicMaterial({ color:0xffffff, vertexColors:true });
  mat.onBeforeCompile = (sh)=>{
    let vs = sh.vertexShader;
    if(qmin){
      sh.uniforms.uQMin  = { value:new THREE.Vector3().fromArray(qmin) };
      sh.uniforms.uQScale= { value:new THREE.Vector3().fromArray(qscale) };
      vs = "uniform vec3 uQMin;\nuniform vec3 uQScale;\n" + vs.replace(
        "#include <begin_vertex>", "vec3 transformed = uQMin + position * uQScale;");
    }
    sh.vertexShader = "attribute float aHidden;\n" + vs.replace(
      "#include <project_vertex>", "#include <project_vertex>\n  if(aHidden>0.5){ gl_Position=vec4(2.0,2.0,2.0,1.0); }");
  };
  return mat;
}
function parseFragxRaw(raw){
  const dv=new DataView(raw);
  const magic=String.fromCharCode(dv.getUint8(0),dv.getUint8(1),dv.getUint8(2),dv.getUint8(3));
  let buf, edgeData=null, edgeCol=null, edgeRanges=null, origin=[0,0,0], qmin=null, qscale=null, fragIsRaw=false;
  if(magic==="FRGX"){
    const ver=dv.getUint32(4,true);
    origin=[dv.getFloat64(8,true),dv.getFloat64(16,true),dv.getFloat64(24,true)];
    if(ver>=3){
      fragIsRaw = (ver>=5);   // ver5=frag raw
      const fragLen=dv.getUint32(32,true), vertN=dv.getUint32(36,true);
      qmin=[dv.getFloat32(40,true),dv.getFloat32(44,true),dv.getFloat32(48,true)];
      qscale=[dv.getFloat32(52,true),dv.getFloat32(56,true),dv.getFloat32(60,true)];
      const base=64;
      buf=raw.slice(base,base+fragLen);
      edgeData=new Uint16Array(raw.slice(base+fragLen, base+fragLen+vertN*6));
      const colOff=base+fragLen+vertN*6;
      edgeCol=new Uint8Array(raw.slice(colOff,colOff+vertN*3));
      if(ver>=4){ const rOff=colOff+vertN*3; const rc=dv.getUint32(rOff,true); edgeRanges=new Uint32Array(raw.slice(rOff+4,rOff+4+rc*12)); }
    } else {
      const fragLen=dv.getUint32(32,true), edgeLen=dv.getUint32(36,true), base=40;
      buf=raw.slice(base,base+fragLen);
      edgeData=new Float32Array(raw.slice(base+fragLen,base+fragLen+edgeLen));
      if(ver>=2){ const colLen=edgeLen/4; edgeCol=new Uint8Array(raw.slice(base+fragLen+edgeLen,base+fragLen+edgeLen+colLen)); }
    }
  } else buf=raw;
  return {buf, edgeData, edgeCol, edgeRanges, origin, qmin, qscale, fragIsRaw};
}
async function loadExtraModels(names, T){
  for(const name of names){
    const t0=performance.now();
    try{
      setLoading("추가 모델 로드 중…", name, 90);
      const res=await fetch(`./data/${encodeURIComponent(name)}.${fmtExt}`);
      if(!res.ok){ console.warn(`[멀티로드] 실패(${name}): HTTP ${res.status}`); continue; }
      const raw=await res.arrayBuffer();
      const p=parseFragxRaw(raw);
      const m=await fragments.load(p.buf, { modelId:name, raw:p.fragIsRaw });
      modelOriginMap.set(m, p.origin);
      m.useCamera(camera); scene.add(m.object);
      await fragments.update(true);
      const mbox = m.box || new THREE.Box3().setFromObject(m.object);
      let eg=null;
      if(p.edgeData){
        const g=new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(p.edgeData,3));
        if(p.edgeCol) g.setAttribute("color", new THREE.BufferAttribute(p.edgeCol,3,true));
        const vN=p.edgeData.length/3;
        if(p.qmin){ const Q=65535; const bb=new THREE.Box3(new THREE.Vector3(p.qmin[0],p.qmin[1],p.qmin[2]),
          new THREE.Vector3(p.qmin[0]+Q*p.qscale[0],p.qmin[1]+Q*p.qscale[1],p.qmin[2]+Q*p.qscale[2]));
          g.boundingBox=bb; g.boundingSphere=bb.getBoundingSphere(new THREE.Sphere()); }
        const eHidden=new Uint8Array(vN); const eHiddenAttr=new THREE.BufferAttribute(eHidden,1);
        g.setAttribute("aHidden", eHiddenAttr);
        const ls=new THREE.LineSegments(g, makeEdgeMaterialFor(p.qmin, p.qscale));
        ls.position.copy(mbox.getCenter(new THREE.Vector3()));   // 엣지=모델 bbox 중심(단일 경로와 동일 정렬 규칙)
        ls.renderOrder=2; ls.frustumCulled=false;
        eg=new THREE.Group(); eg.add(ls); scene.add(eg);
        // 요소별 엣지 숨김용 rangeMap 구축 + 모델별 레지스트리 등록
        const eRange=new Map();
        if(p.edgeRanges){ for(let i=0;i<p.edgeRanges.length;i+=3){ eRange.set(p.edgeRanges[i], {start:p.edgeRanges[i+1], count:p.edgeRanges[i+2]}); } }
        edgeStates.set(m, {group:eg, hidden:eHidden, hiddenAttr:eHiddenAttr, rangeMap:eRange, posAttr:g.getAttribute("position")});
      }
      extraModels.push({name, model:m, box:mbox, edgeGroup:eg, ms:performance.now()-t0});
    }catch(e){ console.warn(`[멀티로드] 오류(${name}):`, e); }
  }
  // 결합 bbox → 카메라 재fit + 전역(box/center/sizeLen) 갱신(단면·카메라가 전체 장면 대상)
  const comb = box ? box.clone() : new THREE.Box3();
  for(const em of extraModels){ if(em.box) comb.union(em.box); }
  if(!comb.isEmpty()){ box=comb; center=comb.getCenter(new THREE.Vector3()); sizeLen=comb.getSize(new THREE.Vector3()).length()||sizeLen; fitAll(); }
  // 트리·객체수는 화면 표시 후 deferPostLoad에서 전 모델 합산(첫 화면 앞당김)
  // 타이밍 리포트
  const rows={}; rows[modelName+" (기준)"]={ms:Math.round(T.total)+"ms"};
  for(const em of extraModels) rows[em.name]={ms:Math.round(em.ms)+"ms"};
  const grand=T.total + extraModels.reduce((s,e)=>s+e.ms,0);
  console.log(`%c[멀티로드] ${1+extraModels.length}개 모델 · 합계 ${Math.round(grand)}ms`,"font-weight:bold;color:#22c55e");
  console.table(rows);
  window.__multiTimings = { models:[modelName,...extraModels.map(e=>e.name)], perModelMs:rows, totalMs:Math.round(grand) };
  setTxt("status", `READY — ${1+extraModels.length}개 모델 멀티로드 · 합계 ${Math.round(grand)}ms`);
  dirty=true;
}
// GPU 역양자화 셰이더 검증: 실제 컴파일(compile) 후 프로그램 링크 성공 여부 확인.
//  실패하면 워커(또는 동기) CPU 역양자화로 엣지를 재구성해 시각 결과를 보장한다.
async function verifyEdgeShader(pe){
  let ok = true;
  try{
    renderer.compile(scene, camera);                       // 셰이더 컴파일 강제
    const gl = renderer.getContext();
    const prog = renderer.properties.get(edgeMat)?.currentProgram?.program;
    if(prog && !gl.getProgramParameter(prog, gl.LINK_STATUS)) ok=false;
    if(gl.getError && gl.getError()!==gl.NO_ERROR) { /* 무해한 잔여 에러는 무시 */ }
  }catch(e){ ok=false; }
  if(ok) return;                                            // GPU 경로 정상
  await edgeFallbackToCPU(pe);
}
// CPU 역양자화 폴백(워커 우선 → 실패 시 동기): 엣지를 Float32 경로로 재구성
async function edgeFallbackToCPU(pe){
  if(!edgeQuant || !(pe.edgeF32 instanceof Uint16Array)) return;
  console.warn("[viewerBplus] GPU 역양자화 미사용 → CPU 역양자화로 폴백");
  setLoading("호환 모드로 지오메트리 준비 중…", null, 92);
  const vertN = pe.edgeF32.length/3;
  const {qmin, qscale} = edgeQuant;
  let f32=null;
  // 워커에 Transferable로 넘기면 원본이 비므로 사본 사용(폴백 재시도 가능하도록)
  try{ f32 = await dequantInWorker(pe.edgeF32.slice(), qmin, qscale, vertN); }
  catch{ try{ f32 = dequantSync(pe.edgeF32, qmin, qscale, vertN); }catch{} }
  if(!f32) return;
  if(edgeGroup){ scene.remove(edgeGroup); edgeGroup.traverse(o=>{ if(o.geometry) o.geometry.dispose(); }); edgeGroup=null; }
  edgeQuant = null;                                         // 이후 onBeforeCompile은 일반 경로
  edgeMat.needsUpdate = true;
  loadEdges(f32, pe.origin, pe.edgeCol, pe.edgeRanges);
  dirty = true;
}
// 반경 r인 구가 화면에 들어오는 카메라 거리.
// three.js fov는 "수직" 기준이라 세로로 긴 화면(aspect<1)은 수평 시야가 그만큼 좁아진다.
//  → 수직·수평 중 더 먼 거리를 채택해야 가로로 긴 모델이 좌우로 잘리지 않는다.
function fitDist(r, margin=1){
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov||60)*0.5);
  const a = Math.min(camera.aspect||1, 1);      // 가로 화면(a>=1)은 수직이 기준
  return r / (t * Math.max(a, 1e-3)) * margin;
}
// dir 방향에서 본 AABB의 "화면상" 반폭·반높이로 거리를 구한다.
// 외접구(대각선) 기준은 납작하거나 가늘고 긴 모델에서 과도하게 멀어져 모델이 작게 보인다.
function fitDistForBox(bb, dir, margin=1.06){
  const c = bb.getCenter(new THREE.Vector3());
  const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0,1,0));
  if(right.lengthSq()<1e-9) right.set(1,0,0);
  right.normalize();
  const camUp = new THREE.Vector3().crossVectors(right, dir).normalize();
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov||60)*0.5);
  const a = Math.max(camera.aspect||1, 1e-3);
  // 카메라를 c+dir*D에 두면 꼭짓점 v의 시선 깊이는 (D - v·dir).
  // 프러스텀 안에 들어오려면 |v·right| ≤ (D-v·dir)·t·a, |v·camUp| ≤ (D-v·dir)·t
  //  → D ≥ v·dir + |가로성분|/(t·a),  D ≥ v·dir + |세로성분|/t  (8개 꼭짓점 중 최대)
  const v = new THREE.Vector3();
  let D = 0;
  for(let i=0;i<8;i++){
    v.set(i&1?bb.max.x:bb.min.x, i&2?bb.max.y:bb.min.y, i&4?bb.max.z:bb.min.z).sub(c);
    const depth = v.dot(dir);
    D = Math.max(D, depth + Math.abs(v.dot(right))/(t*a), depth + Math.abs(v.dot(camUp))/t);
  }
  return D * margin;
}
function fitAll(){
  const dir = new THREE.Vector3(0.6, 0.5, 0.6).normalize();
  const dist = box ? fitDistForBox(box, dir) : fitDist(sizeLen*0.5, 1.14);
  camera.position.copy(center).addScaledVector(dir, dist);
  controls.target.copy(center); controls.update();
  camera.near=sizeLen/1000; camera.far=sizeLen*10; camera.updateProjectionMatrix(); dirty=true;
  syncZoom();   // 줌 이징 goal을 새 카메라 상태로 동기화(충돌 방지)
}

// ── 픽킹 → 선택 + 속성 (Speckle selection sidebar) ──
const MAX_SEL = 100000;    // 선택 상한(사실상 모델 전체 허용) — 대량은 아래 청크 처리로 프리즈 방지
const COLOR_CHUNK = 3000;  // setColor/resetColor 청크 크기(대량 선택 시 UI 양보하며 처리)
// 대량 색상 적용/해제를 청크로 나눠 처리(프리즈 방지 + 세대 토큰으로 최신 선택만 유효)
async function colorChunked(md, ids, color, gen){
  if(!md || !ids || !ids.length) return;
  for(let i=0;i<ids.length;i+=COLOR_CHUNK){
    if(gen!=null && gen!==selGen) return;               // 더 새 선택 시작 → 중단
    const slice=ids.slice(i,i+COLOR_CHUNK);
    try{ if(color) await md.setColor(slice,color); else await md.resetColor(slice); }catch{}
    if(i+COLOR_CHUNK<ids.length) await new Promise(r=>setTimeout(r,0));   // 다음 청크 전 UI 양보
  }
}
async function setVisibleChunked(md, ids, visible){
  if(!md || !ids || !ids.length) return;
  for(let i=0;i<ids.length;i+=COLOR_CHUNK){
    const slice=ids.slice(i,i+COLOR_CHUNK);
    try{ await md.setVisible(slice, visible); }catch{}
    if(i+COLOR_CHUNK<ids.length) await new Promise(r=>setTimeout(r,0));
  }
}
let selById = new Map();   // 모델별 선택 { fragmentsModel → localId[] } — 멀티모델 선택(박스선택이 두 모델에 걸칠 때) 권위 소스
let selectedIds = [];      // 위 selById의 평탄화(개수·상태·박스병합용)
let primaryId = null;      // 속성 패널에 표시할 대표(마지막 선택)
function selModelOfId(id){ for(const [md,ids] of selById){ if(ids.includes(id)) return md; } return selModel||model; }
function flatSel(){ selectedIds=[...selById.values()].flat(); return selectedIds; }
// 줌용 실제 위치: raycast localId와 getBoxes id 공간이 달라 getBoxes가 NaN → raycast 히트 지점을 직접 보관.
const selPointMap = new Map();  // localId → THREE.Vector3(히트 지점, fragments world)
let xrayOn=false, wireOn=false;   // 투시/와이어 모드(상호 배타, setOpacity 기반)
let isoActive=false, isoKeepIds=[];   // 격리 모드: isoKeepIds만 표시(나머지 숨김). hiddenSet과 독립.
let isoKeepMap=new Map();             // 멀티모델 격리: {model → 유지 localId[]} (map에 없는 모델은 통째 숨김)
// 현재 선택이 전부 숨김 상태인지 / 현재 선택으로 격리 중인지 (버튼 라벨·on 판정의 단일 진실)
function selAllHidden(){ return selectedIds.length>0 && [...selById].every(([md,ids])=>ids.every(id=>hiddenOf(md).has(id))); }
function selIsIsolated(){ if(!isoActive || !selById.size || isoKeepMap.size!==selById.size) return false; for(const [md,ids] of selById){ const k=isoKeepMap.get(md)||[]; if(k.length!==ids.length || !ids.every(id=>k.includes(id))) return false; } return true; }
// Speckle selection/Sidebar 액션 라벨·활성 — 실제 상태(hiddenSet/isoActive)에서 파생
function refreshActions(){
  const h=$("btnHide"), i=$("btnIso");
  const hid=selAllHidden(), iso=selIsIsolated();
  if(h){ setTxt("hideLbl", hid?"보이기":"숨기기"); h.classList.toggle("on",hid); }
  if(i){ setTxt("isoLbl", iso?"하이라이트중":"하이라이트"); i.classList.toggle("on",iso); }
}
// 선택 집합 적용: 이전 색 해제 → 새 색 → 속성 패널 갱신
// 세대 토큰: 빠른 연속 클릭 시 오래된 요청은 각 await 후 중단(최신만 유효) → 하이라이트 색 desync 방지
let selGen = 0;
// propsId: 지정 시 3D는 ids 전체를 하이라이트하되 사이드바엔 그 객체 단일 속성만 표시
//   (구버전 Speckle식: IFCSITE/IFCBUILDINGSTOREY 등 컨테이너 노드 선택 → 컨테이너 속성 표시)
// 모델별 선택 적용 (map: model→localId[]). 박스선택 등 멀티모델 선택의 핵심 경로.
async function applySelectionMap(map, pModel, primary, propsId=null){
  const gen = ++selGen;
  const prev = selById;
  // ① 상태·트리·속성 "즉시" 반영 — 느린 3D 색상(대형모델 setColor 수초) 앞에 둬서 체감 반응성 확보
  selById = map; selModel = pModel || model; flatSel();
  primaryId = (primary!=null) ? primary : (selectedIds.length ? selectedIds[selectedIds.length-1] : null);
  if(typeof refreshTreeSel==="function") refreshTreeSel();          // 트리 하이라이트 즉시
  if(!selectedIds.length){ $("sidebar").style.display="none"; }
  else if(propsId!=null){ showSingleProps(propsId, pModel); }        // 속성 패널 즉시(내부 async는 백그라운드)
  else { showMultiProps(); }
  // ② 3D 강조: 타일 인덱스 청크 오버레이(≈11ms, 개수 무관 즉시). setColor per-item 경로 대체.
  prev;   // (구 setColor 해제 불필요 — 오버레이는 통째 재빌드)
  await rebuildSelOverlay();
}
// 단일 모델 선택(트리·3D클릭) — activeModel 기준으로 map 구성
async function applySelection(ids, primary, propsId=null){
  const md = activeModel || model;
  return applySelectionMap(ids.length? new Map([[md, ids.slice()]]) : new Map(), md, primary, propsId);
}
// 단일 객체 속성 표시(사이드바)
async function showSingleProps(id, md){
  refreshActions(); $("sidebar").style.display="flex";
  const rows=await fetchRows(id, md);
  setTxt("selName", nameFromRows(rows, id));
  $("props").innerHTML = rowsHtml(rows);
  syncPropSearchVisible(); applyPropSearch();
}
async function clearSel(){
  ++selGen;                                                   // 진행 중인 선택 요청 무효화
  if(selById.size){
    selById=new Map(); selectedIds=[]; primaryId=null; selPointMap.clear();
    clearSelOverlay(); dirty=true;                              // 오버레이 즉시 제거
    if(typeof refreshTreeSel==="function") refreshTreeSel();
  }
  $("sidebar").style.display="none"; syncPropSearchVisible();
}
const V = (x)=> (x&&typeof x==="object"&&"value" in x)? x.value : x;   // {value:..} 언랩
const esc=(s)=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
// 한 요소의 속성 rows 조회 (기본 속성 + Pset)
async function fetchRows(localId, md){
  let data=null;
  try{ const arr = await (md||selModelOfId(localId)||activeModel||model).getItemsData([localId], { attributesDefault:true,
        relations:{ IsDefinedBy:{attributes:true, relations:true} } }); data=arr&&arr[0]; }catch(e){}
  const rows=[["Local ID", String(localId)]];
  if(data){
    for(const k of ["Name","ObjectType","Tag","PredefinedType","Description"]){
      if(data[k]!=null){ const v=V(data[k]); if(v!=null&&v!=="") rows.push([k, String(v)]); }
    }
    const def = data.IsDefinedBy;
    if(Array.isArray(def)) for(const ps of def){
      const props = ps.HasProperties || ps.Quantities;
      if(!Array.isArray(props)) continue;
      const pname = V(ps.Name) || "Pset";
      for(const p of props){
        const nm = V(p.Name); if(nm==null) continue;
        const cand = p.NominalValue ?? p.LengthValue ?? p.AreaValue ?? p.VolumeValue ?? p.CountValue ?? p.Value ?? p.NumberValue;
        let val = V(cand);
        rows.push([`${pname} · ${nm}`, (val==null||val==="")?"—":String(val)]);
      }
    }
  }
  return rows;
}
function rowsHtml(rows){
  const seen=new Set();
  const clean = rows.filter(([k,v])=>{ if(!k||v==="undefined"||v==="")return false; const key=k+"="+v; if(seen.has(key))return false; seen.add(key); return true; }).slice(0,300);
  // "Pset · 속성" 키는 Pset명 기준으로 접이식 그룹(트리)으로 묶고, 기본 속성(구분자 없음)은 상단에 평면 표시
  const base=[], groups=new Map();
  for(const [k,v] of clean){
    const idx=k.indexOf(" · ");
    if(idx<0){ base.push([k,v]); }
    else { const g=k.slice(0,idx), sub=k.slice(idx+3); if(!groups.has(g)) groups.set(g,[]); groups.get(g).push([sub,v]); }
  }
  const prow=([k,v])=>`<div class="prow"><div class="pk">${esc(k)}</div><div class="pv">${esc(v)}</div></div>`;
  const section=(name,items,open)=>`<details class="pgroup"${open?" open":""}><summary class="pghead"><span class="pgchev"></span><span class="pgname">${esc(name)}</span><span class="pgn">${items.length}</span></summary><div class="pgbody">${items.map(prow).join("")}</div></details>`;
  // 기본 속성도 하나의 섹션으로 묶어 전체를 균일한 카드형으로 정렬
  let html="";
  if(base.length) html += section("기본정보", base, true);
  for(const [g,items] of groups) html += section(g, items, true);
  return html || `<div style="padding:8px;color:var(--foreground-2)">속성 데이터 없음</div>`;
}
function nameFromRows(rows, fallback){
  const nameRow = rows.find(([k])=>/(^|·\s)Name\b/i.test(k) || /_Name/.test(k));
  return nameRow ? nameRow[1] : String(fallback);
}
// ── 속성 검색 (사이드바) ────────────────────────────────────────────────
// 렌더된 속성 행(.prow)을 이름·값 기준으로 필터링. 일치 행만 표시하고 해당 그룹은 자동 펼침.
let propSearchTerm="";
function markText(el, text, q){
  el.textContent="";
  const i=text.toLowerCase().indexOf(q);
  if(i<0){ el.textContent=text; return false; }
  el.append(text.slice(0,i));
  const mk=document.createElement("mark"); mk.textContent=text.slice(i,i+q.length); el.append(mk);
  el.append(text.slice(i+q.length));
  return true;
}
function applyPropSearch(){
  const box=$("props"); if(!box) return;
  const q=propSearchTerm.trim().toLowerCase();
  // 없던 안내문 준비
  let noHit=$("propNoHit");
  if(!noHit){ noHit=document.createElement("div"); noHit.id="propNoHit"; noHit.textContent="일치하는 속성이 없습니다"; box.appendChild(noHit); }
  if(!q){
    box.classList.remove("filtering");
    box.querySelectorAll(".prow").forEach(r=>{ r.classList.remove("hit");
      const k=r.querySelector(".pk"), v=r.querySelector(".pv");
      if(k&&k.dataset.raw!==undefined) k.textContent=k.dataset.raw;
      if(v&&v.dataset.raw!==undefined) v.textContent=v.dataset.raw; });
    box.querySelectorAll(".pgroup").forEach(g=>{ g.classList.remove("nohit"); if(g.dataset.wasOpen==="0") g.removeAttribute("open"); delete g.dataset.wasOpen; });
    noHit.classList.remove("on");
    return;
  }
  box.classList.add("filtering");
  let total=0;
  box.querySelectorAll(".pgroup").forEach(g=>{
    if(g.dataset.wasOpen===undefined) g.dataset.wasOpen = g.hasAttribute("open") ? "1" : "0";   // 원래 상태 기억
    let hits=0;
    g.querySelectorAll(".prow").forEach(r=>{
      const k=r.querySelector(".pk"), v=r.querySelector(".pv");
      if(k && k.dataset.raw===undefined) k.dataset.raw=k.textContent;
      if(v && v.dataset.raw===undefined) v.dataset.raw=v.textContent;
      const kt=k?k.dataset.raw:"", vt=v?v.dataset.raw:"";
      const hit = kt.toLowerCase().includes(q) || vt.toLowerCase().includes(q);
      r.classList.toggle("hit", hit);
      if(hit){ hits++; if(k) markText(k, kt, q); if(v) markText(v, vt, q); }
      else { if(k) k.textContent=kt; if(v) v.textContent=vt; }
    });
    g.classList.toggle("nohit", hits===0);
    if(hits>0) g.setAttribute("open","");    // 일치가 있으면 자동 펼침
    total+=hits;
  });
  // 그룹 밖(있다면) 단독 행도 처리
  box.querySelectorAll(":scope > .prow").forEach(r=>{
    const k=r.querySelector(".pk"), v=r.querySelector(".pv");
    if(k && k.dataset.raw===undefined) k.dataset.raw=k.textContent;
    if(v && v.dataset.raw===undefined) v.dataset.raw=v.textContent;
    const kt=k?k.dataset.raw:"", vt=v?v.dataset.raw:"";
    const hit=kt.toLowerCase().includes(q)||vt.toLowerCase().includes(q);
    r.classList.toggle("hit",hit);
    if(hit){ total++; if(k) markText(k,kt,q); if(v) markText(v,vt,q); }
    else { if(k) k.textContent=kt; if(v) v.textContent=vt; }
  });
  noHit.classList.toggle("on", total===0);
}
// 사이드바 표시 여부에 따라 검색창 노출
function syncPropSearchVisible(){
  const w=$("propSearchWrap"); if(!w) return;
  const on = $("sidebar").style.display!=="none" && $("props").children.length>0;
  w.classList.toggle("show", on);
}
if($("propSearch")){
  const inp=$("propSearch"), wrap=$("propSearchWrap");
  let t=null;
  inp.addEventListener("input", ()=>{
    wrap.classList.toggle("has", !!inp.value);
    propSearchTerm=inp.value;
    if(t) clearTimeout(t);
    t=setTimeout(applyPropSearch, 120);
  });
  inp.addEventListener("keydown", (e)=>{ if(e.key==="Escape"){ inp.value=""; propSearchTerm=""; wrap.classList.remove("has"); applyPropSearch(); inp.blur(); } });
  $("propSearchClear").onclick=()=>{ inp.value=""; propSearchTerm=""; wrap.classList.remove("has"); applyPropSearch(); inp.focus(); };
}
// 선택 요소 속성 표시: 단일=바로 표시, 다중=접이식 아코디언(각 객체 펼쳐 속성 확인, Speckle selection Sidebar)
async function showMultiProps(){
  refreshActions();   // 새 선택 기준으로 숨김/격리 상태 파생 반영
  $("sidebar").style.display="flex";
  const ids=selectedIds, primary=primaryId, n=ids.length;
  if(n===1){ await showSingleProps(ids[0], selModelOfId(ids[0])); return; }
  // 다중: 대표를 맨 앞으로, "더 보기"로 배치(50개)씩 아코디언 추가(전체 표시 가능)
  const ordered = (primary!=null) ? [primary, ...ids.filter(i=>i!==primary)] : ids.slice();
  const PROP_PAGE=50;
  setTxt("selName", `${n}개 객체 선택됨`);
  $("props").innerHTML="";
  const listEl=document.createElement("div"); $("props").appendChild(listEl);
  const moreBtn=document.createElement("button"); moreBtn.className="omore"; moreBtn.style.display="none"; $("props").appendChild(moreBtn);
  let shownCount=0;
  async function renderBatch(){
    const batch=ordered.slice(shownCount, shownCount+PROP_PAGE); if(!batch.length) return;
    let names={};
    // 멀티모델: id별 소속 모델로 묶어 조회(localId 충돌 방지)
    const byModel=new Map(); for(const id of batch){ const md=selModelOfId(id); if(!byModel.has(md))byModel.set(md,[]); byModel.get(md).push(id); }
    for(const [md, mids] of byModel){
      try{ const arr=await md.getItemsData(mids,{attributesDefault:true}); mids.forEach((id,i)=>{ const d=arr&&arr[i]; names[id]=d?(V(d.Name)||V(d.ObjectType)||("#"+id)):("#"+id); }); }
      catch{ mids.forEach(id=>names[id]="#"+id); }
    }
    for(const id of batch){
      const acc=document.createElement("div"); acc.className="oacc"; acc.dataset.id=id;
      acc.innerHTML=`<div class="ohead"><span class="ochev">▸</span><span class="oname">${esc(names[id])}</span></div><div class="obody"></div>`;
      const head=acc.querySelector(".ohead"), body=acc.querySelector(".obody"), chev=acc.querySelector(".ochev");
      head.onclick=async()=>{ const open=acc.classList.toggle("open"); chev.textContent=open?"▾":"▸";
        if(open && !body.dataset.loaded){ body.innerHTML=`<div class="ploading">불러오는 중…</div>`; const rows=await fetchRows(+acc.dataset.id, selModelOfId(+acc.dataset.id)); body.innerHTML=rowsHtml(rows); body.dataset.loaded="1"; applyPropSearch(); } };
      listEl.appendChild(acc);
    }
    shownCount+=batch.length;
    const remain=n-shownCount;
    if(remain>0){ moreBtn.style.display="block"; moreBtn.textContent=`더 보기 (${remain}개 남음)`; } else moreBtn.style.display="none";
  }
  moreBtn.onclick=()=>renderBatch();
  await renderBatch();   // 첫 페이지 — 다중 선택 시 모든 객체 아코디언은 접힌 상태로 시작(사용자가 클릭해 펼침)
  syncPropSearchVisible();
}

// ── 선택 상호작용: 클릭(단일) / Shift+클릭(토글) / Shift+드래그(러버밴드 박스) ──
// Shift가 눌린 동안 회전을 꺼서 좌드래그를 박스 선택 제스처로 사용(회전 충돌 방지).
const dom = renderer.domElement;
// ── 마우스 커서 상태 (xeokit CameraControl._cursors 규칙) ──────────────────
//  rotate=grabbing / pan=move / dolly=zoom-in·zoom-out / 측정=crosshair / 기즈모=pointer / 기본=default
const CURSOR = { rotate:"grabbing", pan:"move", zoomIn:"zoom-in", zoomOut:"zoom-out",
                 measure:"crosshair", box:"crosshair", grab:"grab", pointer:"pointer", def:"default" };
let cursorLock=null, zoomCursorTimer=null;   // cursorLock: 드래그 등 조작 중 고정
let zoomCursorUntil=0, lastZoomCur="zoom-in";   // 이 시각까지는 줌 커서 유지(다른 갱신이 덮어쓰지 않도록)
function setCursor(c){ if(dom.style.cursor!==c) dom.style.cursor=c; }
// 조작 중이 아닐 때의 기본 커서(모드에 따라)
function idleCursor(){
  if(measType) return CURSOR.measure;                       // 측정 모드: 십자
  if(shiftHeld) return CURSOR.box;                          // Shift: 박스 선택 제스처
  if(secStyle==="plan") return CURSOR.grab;                 // 평면도: 손(팬 전용)
  return CURSOR.def;
}
function refreshCursor(){
  if(lastPointerTouch){ setCursor(CURSOR.def); return; }   // 터치 환경: 커서 의미 없음
  if(!cursorLock && performance.now()<zoomCursorUntil) return;   // 줌 커서 표시 중엔 유지
  setCursor(cursorLock || idleCursor());
}
let lastPointerTouch=false;
function lockCursor(c){ if(lastPointerTouch) return; zoomCursorUntil=0; cursorLock=c; setCursor(c); }
function unlockCursor(){ cursorLock=null; refreshCursor(); }
// 휠 줌: 방향에 따라 zoom-in/zoom-out을 잠깐 표시(xeokit dollyForward/Backward)
function flashZoomCursor(deltaY){
  if(cursorLock) return;
  zoomCursorUntil = performance.now()+320;
  lastZoomCur = deltaY<0 ? CURSOR.zoomIn : CURSOR.zoomOut;
  setCursor(lastZoomCur);
  if(zoomCursorTimer) clearTimeout(zoomCursorTimer);
  zoomCursorTimer=setTimeout(()=>{ zoomCursorTimer=null; zoomCursorUntil=0; refreshCursor(); }, 320);
}
dom.addEventListener("mouseleave", ()=>{ if(!cursorLock && performance.now()>=zoomCursorUntil) setCursor(CURSOR.def); });
dom.addEventListener("mouseenter", ()=> refreshCursor());
let shiftHeld=false;
window.addEventListener("keydown", e=>{ if(e.key==="Shift"&&!shiftHeld){ shiftHeld=true; controls.enableRotate=false; refreshCursor(); } });
window.addEventListener("keyup",   e=>{ if(e.key==="Shift"){ shiftHeld=false; controls.enableRotate=true; refreshCursor(); } });
window.addEventListener("blur",    ()=>{ if(shiftHeld){ shiftHeld=false; controls.enableRotate=true; refreshCursor(); } });

const selBox=document.createElement("div"); selBox.id="selbox"; document.body.appendChild(selBox);
function showSelBox(x0,y0,x1,y1){ const l=Math.min(x0,x1),t=Math.min(y0,y1),w=Math.abs(x1-x0),h=Math.abs(y1-y0);
  selBox.style.cssText=`display:block;left:${l}px;top:${t}px;width:${w}px;height:${h}px`; }
function hideSelBox(){ selBox.style.display="none"; }

// ── 터치 제스처 (태블릿·모바일) ─────────────────────────────────────────
//  1손가락: 회전(평면도에선 팬) · 탭=선택  — 기존 포인터 로직 그대로 사용
//  2손가락: 핀치 줌 + 이동(팬)            — 여기서 처리(휠/우클릭이 없는 환경 대응)
const touchPts=new Map();          // pointerId → {x,y}
let pinchPrev=null, twoFinger=false;
function touchCenter(){ const a=[...touchPts.values()]; return { x:(a[0].x+a[1].x)/2, y:(a[0].y+a[1].y)/2,
  d:Math.hypot(a[1].x-a[0].x, a[1].y-a[0].y) }; }
dom.addEventListener("pointerdown", (e)=>{
  lastPointerTouch = (e.pointerType==="touch");
  if(e.pointerType!=="touch") return;
  touchPts.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(touchPts.size===2){
    twoFinger=true;
    pdActive=false; hideSelBox();          // 진행 중이던 1손가락 동작(선택/회전) 취소
    controls.enableRotate=false;           // 2손가락 동안 회전 잠금
    pinchPrev=touchCenter();
  }
}, true);   // capture: 다른 핸들러보다 먼저 상태 확정
dom.addEventListener("pointermove", (e)=>{
  if(e.pointerType!=="touch" || !touchPts.has(e.pointerId)) return;
  touchPts.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(twoFinger && touchPts.size===2 && pinchPrev){
    const cur=touchCenter();
    // 핀치: 손가락 간격 비율만큼 즉시 줌(벌리면 확대)
    if(pinchPrev.d>1 && cur.d>1 && Math.abs(cur.d-pinchPrev.d)>0.5) pinchZoom(cur.d/pinchPrev.d);
    // 두 손가락 이동: 화면 팬
    const mx=cur.x-pinchPrev.x, my=cur.y-pinchPrev.y;
    if(Math.abs(mx)>0.3||Math.abs(my)>0.3) panByScreen(mx,my);
    pinchPrev=cur; e.preventDefault(); e.stopPropagation();
  }
}, true);
function endTouch(e){
  if(e.pointerType!=="touch") return;
  touchPts.delete(e.pointerId);
  if(touchPts.size<2){
    pinchPrev=null;
    if(twoFinger){ twoFinger=false; if(secStyle!=="plan") controls.enableRotate=true; syncZoom();
      pdActive=false;                      // 남은 한 손가락으로 오작동(선택/회전) 방지
    }
  }
}
dom.addEventListener("pointerup", endTouch, true);
dom.addEventListener("pointercancel", endTouch, true);
// 브라우저 기본 제스처(핀치 확대·스크롤) 차단 — 캔버스 위에서만
dom.style.touchAction="none";

let pdActive=false, pdx=0, pdy=0, pmoved=false, pdShift=false;
dom.addEventListener("pointerdown", (e)=>{
  if(e.pointerType==="touch" && touchPts.size>=2) return;   // 2손가락 제스처 중엔 선택/회전 로직 무시
  if(e.button!==0) return;   // 좌클릭만 (우클릭 팬/중클릭 제외)
  if(secStyle==="plan"){   // 평면도: 좌드래그=팬, 좌클릭=선택 (회전 없음)
    pdActive=true; pdx=e.clientX; pdy=e.clientY; pmoved=false; pdShift=false; planLastX=e.clientX; planLastY=e.clientY;
    lockCursor(CURSOR.rotate); return;   // 잡아끄는 느낌(grabbing)
  }
  if(secStyle==="plane"){
    if((secObbTCtl&&secObbTCtl.axis)||(secObbRCtl&&secObbRCtl.axis)){ pdActive=false; return; }   // 회전형 기즈모 조작 → 위임
    if(!shiftHeld && !measType){ const f=pickObbFace(e.clientX,e.clientY); if(f){ startObbFaceDrag(f,e.clientX,e.clientY); e.preventDefault(); pdActive=false; lockCursor(CURSOR.pan); return; } }  // 면 드래그 리사이즈
  }
  pdActive=true; pdx=e.clientX; pdy=e.clientY; pmoved=false; pdShift=shiftHeld;
  if(measType) lockCursor(CURSOR.measure);
  else if(shiftHeld) lockCursor(CURSOR.box);     // Shift 드래그 = 박스 선택
  else lockCursor(CURSOR.rotate);                // 좌드래그 = 회전(grabbing)
});
window.addEventListener("pointermove", (e)=>{
  if(twoFinger) return;                                            // 2손가락 제스처 중엔 단일 포인터 로직 정지
  if(secObbFaceDrag){ dragObbFace(e.clientX,e.clientY); return; }   // 회전형 면 드래그
  if(secStyle==="plan" && pdActive){   // 평면도 좌드래그 = 팬
    if(!pmoved && Math.hypot(e.clientX-pdx,e.clientY-pdy)>4) pmoved=true;
    if(pmoved){ panByScreen(e.clientX-planLastX, e.clientY-planLastY); planLastX=e.clientX; planLastY=e.clientY; }
    return;
  }
  if(!pdActive) return;
  if(!pmoved && Math.hypot(e.clientX-pdx, e.clientY-pdy)>5) pmoved=true;
  if(pmoved && pdShift) showSelBox(pdx,pdy,e.clientX,e.clientY);   // Shift 드래그만 박스 표시
});
window.addEventListener("pointerup", async (e)=>{
  if(twoFinger){ pdActive=false; return; }                          // 2손가락 제스처 종료 직후 오작동 방지
  if(secObbFaceDrag){ endObbFaceDrag(); unlockCursor(); return; }   // 회전형 면 드래그 종료
  if(secStyle==="plan"){ if(pdActive){ pdActive=false; unlockCursor(); if(!pmoved) await pickAt(e.clientX,e.clientY,false); } return; }   // 평면도: 이동 안했으면 선택
  if(!pdActive) return; pdActive=false; hideSelBox(); unlockCursor();
  if(measType){ if(!pmoved) await measureClick(e.clientX, e.clientY); return; }
  if(pdShift){
    if(pmoved) await boxSelect(pdx,pdy,e.clientX,e.clientY);   // 러버밴드 박스(기존 선택에 추가)
    else await pickAt(e.clientX,e.clientY,true);              // Shift+클릭 토글
  } else if(!pmoved){
    await pickAt(e.clientX,e.clientY,false);                  // 단일 클릭(드래그=회전은 선택 안 함)
  }
});

async function pickAt(clientX, clientY, toggle){
  const rect=dom.getBoundingClientRect();
  const mouse=new THREE.Vector2(clientX-rect.left, clientY-rect.top);
  // 멀티모델: 모든 모델 레이캐스트 → 가장 가까운 히트의 모델을 선택 대상으로
  const r=await raycastAny({camera,mouse,dom}); let hit=r?r.h:null; if(r) activeModel=r.md;
  if(hit && hit.localId!=null){
    const hm=activeModel||model;
    if(toggle){
      // Shift+클릭: 해당 모델 선택에 토글, 다른 모델 선택은 유지(멀티모델 다중선택)
      const map=new Map(); for(const [md,ids] of selById) map.set(md, ids.slice());
      const cur=map.get(hm)||[];
      if(cur.includes(hit.localId)){ const nx=cur.filter(i=>i!==hit.localId); selPointMap.delete(hit.localId); if(nx.length) map.set(hm,nx); else map.delete(hm); }
      else { map.set(hm, [...cur, hit.localId]); if(hit.point) selPointMap.set(hit.localId, hit.point.clone()); }
      await applySelectionMap(map, hm, hit.localId);
    } else {
      selPointMap.clear(); if(hit.point) selPointMap.set(hit.localId, hit.point.clone());
      await applySelectionMap(new Map([[hm,[hit.localId]]]), hm, hit.localId);
    }
  } else if(!toggle){ await clearSel(); }
}

// 러버밴드 박스: fragments 내장 rectangleRaycast로 사각형에 걸친 요소 모두 선택(기존 선택에 추가).
// (수동 투영 대신 내장 API → raycast와 동일한 localId 공간, GPU 픽 기반으로 정확·고속)
async function boxSelect(x0,y0,x1,y1){
  const rect=dom.getBoundingClientRect();
  const tl=new THREE.Vector2(Math.min(x0,x1)-rect.left, Math.min(y0,y1)-rect.top);
  const br=new THREE.Vector2(Math.max(x0,x1)-rect.left, Math.max(y0,y1)-rect.top);
  // 멀티모델: 각 모델에서 박스 raycast → 걸린 모든 모델의 객체를 선택(기존 selById에 병합)
  const map=new Map(); let foundN=0, pModel=null, wantPrimary=null;
  for(const [md, ids] of selById) map.set(md, ids.slice());   // 기존 선택 유지(추가)
  for(const md of allModels()){
    let ids=[]; try{ const res=await md.rectangleRaycast({ camera, dom, topLeft:tl, bottomRight:br, fullyIncluded:false }); if(res && res.localIds) ids=res.localIds; }catch(e){}
    if(!ids.length) continue;
    foundN += ids.length;
    const cur=map.get(md)||[]; map.set(md, Array.from(new Set([...cur, ...ids])));
    pModel=md; wantPrimary=ids[ids.length-1];   // 대표는 마지막으로 걸린 모델의 마지막 객체
  }
  // 전체 상한(프리즈 방지) — 모델별로 비례 배분해 잘라냄
  let total=[...map.values()].reduce((s,a)=>s+a.length,0); let capped=false;
  if(total>MAX_SEL){ capped=true; let rem=MAX_SEL; for(const [md,ids] of map){ const take=Math.max(0,Math.min(ids.length, Math.round(MAX_SEL*ids.length/total))); map.set(md, ids.slice(0,take)); rem-=take; } }
  pModel = pModel || selModel || activeModel || model;
  const primary = (wantPrimary!=null && (map.get(pModel)||[]).includes(wantPrimary)) ? wantPrimary : ([...map.values()].flat().slice(-1)[0] ?? null);
  await applySelectionMap(map, pModel, primary);
  // 줌용 대표 지점: 박스 중심을 대표 모델로 raycast
  if(primary!=null){ try{ const cx=(tl.x+br.x)/2, cy=(tl.y+br.y)/2; const h=await pModel.raycast({camera,mouse:new THREE.Vector2(cx,cy),dom}); if(h&&h.point) selPointMap.set(primary, h.point.clone()); }catch{} }
  setTxt("status", `박스 선택: ${foundN}개 (총 ${selectedIds.length}개${capped?` · 상한 ${MAX_SEL}개 적용`:""})`);
}

// ── 객체 탐색 트리 (Speckle Explorer TreeItem 구조) ──
const HOVER = { r:1.0, g:0.62, b:0.15, a:1.0 };   // 호버 하이라이트 색
// 숨김은 여러 모델에 걸칠 수 있어 모델별로 분리 관리(멀티로드 localId 충돌 방지)
const hiddenByModel = new Map();               // fragmentsModel → Set<localId>
function hiddenOf(md){ md=md||model; let s=hiddenByModel.get(md); if(!s){ s=new Set(); hiddenByModel.set(md,s); } return s; }
function anyHiddenCount(){ let n=0; for(const s of hiddenByModel.values()) n+=s.size; return n; }
function clearAllHidden(){ hiddenByModel.clear(); }
let isolatedNode = null;       // 현재 격리 노드
let treeRoot = null;           // 트리 루트 노드(상태 초기화용)
function resetTreeState(){ clearAllHidden(); isolatedNode=null; isoActive=false; isoKeepIds=[];
  const roots = (treeRoots&&treeRoots.length)? treeRoots.map(r=>r.tree) : (treeRoot?[treeRoot]:[]);
  for(const rt of roots)(function clr(n){ n._hidden=false; if(n.children) for(const c of n.children) clr(c); })(rt);
  allTreeRows().forEach(updateRowState); refreshActions(); }
const TI_ZOOM='<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>';
const TI_EYE='<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const TI_EYEOFF='<svg viewBox="0 0 24 24"><path d="M9.9 5A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a13 13 0 0 1-2 2.8"/><path d="M6.6 6.6A13 13 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 4.5-1"/><path d="M14 14.2a3 3 0 0 1-4.2-4.2"/><path d="m2 2 20 20"/></svg>';
const TI_FUNNEL='<svg viewBox="0 0 24 24"><path d="M22 3H2l8 9.5V19l4 2v-8.5Z"/></svg>';
const TI_FUNNELX='<svg viewBox="0 0 24 24"><path d="M13 13.5 22 3H8"/><path d="M2 3l8 9.5V19l4 2v-6"/><path d="m2 2 20 20"/></svg>';

function nodeIds(node){ const out=[]; (function rec(n){ if(n.localId!=null) out.push(n.localId); if(n.children) for(const c of n.children) rec(c); })(node); return out; }
function shallowIds(node){ if(node.localId!=null) return [node.localId]; return (node.children||[]).map(c=>c.localId).filter(x=>x!=null); }
function frameBox(bb){
  const c=bb.getCenter(new THREE.Vector3()); if(!isFinite(c.x)){ fitAll(); return; }
  const boxR=bb.getSize(new THREE.Vector3()).length()*0.5;
  const dist=Math.max(fitDist(boxR, 1.4), sizeLen*0.03);
  const dir=new THREE.Vector3().subVectors(camera.position, controls.target); if(dir.lengthSq()<1e-9) dir.set(1,0.8,1); dir.normalize();
  camera.position.copy(c).addScaledVector(dir,dist); controls.target.copy(c);
  camera.near=Math.max(dist*0.02,0.01); camera.far=dist+sizeLen*2.5; camera.updateProjectionMatrix();
  controls.update(); syncZoom(); dirty=true;
}
const TREE_PAGE=10;   // 자식 페이지 크기(Speckle View More)
// 레벨 단위로 Name을 배치 조회해 헤더에 채움(요소별 getItemsData 남발 방지)
async function fetchNames(nodes){
  const ids=nodes.map(n=>n.localId).filter(id=>id!=null); if(!ids.length) return;
  let data=null; try{ data=await mdlOf(nodes[0]).getItemsData(ids,{attributesDefault:true}); }catch{}
  if(!data) return;
  const nameFor={}; ids.forEach((id,i)=>{ const d=data[i]; nameFor[id]= d ? (V(d.Name)||V(d.ObjectType)||null) : null; });
  for(const n of nodes){ if(n._fixedName) continue; const nm=nameFor[n.localId]; if(nm && n._row && n._row._nm) n._row._nm.textContent=nm; }
}
// getSpatialStructure는 "카테고리 래퍼(localId 없음) → 객체(localId, 카테고리 없음)"가 교차하는 구조.
// Speckle Explorer처럼 한 줄에 [Name(헤더) + 타입(서브헤더)]을 담도록 래퍼를 평탄화해 객체 노드로 병합.
function transformTree(raw){
  const build=(obj, cat)=>{
    const dn={ localId:obj.localId, category:cat, children:[] };
    for(const w of (obj.children||[])){
      if(w.localId!=null) dn.children.push(build(w, w.category||cat));            // 직접 객체
      else if(w.children) for(const o of w.children) dn.children.push(build(o, w.category));  // 카테고리 래퍼 → 자식 객체 승격(타입=래퍼 카테고리)
    }
    return dn;
  };
  if(raw.localId!=null) return build(raw, raw.category);
  const proj=(raw.children||[]).find(c=>c.localId!=null);   // 최상위 IFCPROJECT 래퍼 → 프로젝트 객체
  return build(proj||raw, raw.category);
}
// ── 멀티모델 라우팅: 노드마다 자기 fragments 모델(_model)을 알게 하고, 트리 액션을 그 모델로 라우팅 ──
//  (두 모델의 localId가 겹칠 수 있으므로 선택·속성·숨김은 반드시 노드의 모델을 대상으로 해야 함)
let treeRoots=[];            // [{model, tree}]
let activeModel=null;        // 현재 트리 액션(선택/속성/줌/호버) 대상 모델
let selModel=null;           // 현재 selectedIds가 속한 모델
function allModels(){ return [model, ...extraModels.map(e=>e.model)]; }
function mdlOf(node){ return (node && node._model) || model; }
function stampModel(node, md){ node._model=md; if(node.children) for(const c of node.children) stampModel(c, md); }
// 여러 모델에 걸쳐 레이캐스트 → 가장 가까운 히트의 {model, hit} 반환(3D 클릭 선택을 멀티모델 지원)
async function raycastAny(params){
  let best=null;
  for(const md of allModels()){
    let h=null; try{ h=await md.raycast(params); }catch{}
    if(h){ const d=(h.distance!=null)?h.distance:0; if(!best||d<best.d){ best={md,h,d}; } }
  }
  return best;   // {md, h, d} | null
}
async function buildTree(){
  const root=$("tree"); root.innerHTML=""; treeRoots=[]; const rootNodes=[];
  const mds=allModels(); const names=[modelName,...EXTRA_MODELS]; const multi=mds.length>1;
  for(let i=0;i<mds.length;i++){ const md=mds[i];
    let raw=null; try{ raw = await md.getSpatialStructure(); }catch(e){ continue; }
    const tree = transformTree(raw); stampModel(tree, md);
    if(multi) tree._fixedName = names[i] || ("모델 "+(i+1));   // 멀티: 루트 라벨을 모델 파일명으로(프로젝트 구분)
    treeRoots.push({model:md, tree});
    root.appendChild(renderNode(tree,0));
    rootNodes.push(tree);
  }
  clearAllHidden(); isolatedNode=null; treeRoot = treeRoots[0]?.tree || null;
  activeModel=model; selModel=selModel||model;
  for(const n of rootNodes) fetchNames([n]);   // 루트는 서로 다른 모델 → 개별 조회
  buildSearchIndex();   // 검색 인덱스는 백그라운드로 채움(모델별)
}

// ── 트리 검색 (이름/타입) ───────────────────────────────────────────────
// 트리 노드를 평탄화해 인덱스를 만들고, 이름은 배치로 백그라운드 조회(대형 모델에서 UI 블로킹 방지).
const SEARCH_BATCH=4000, SEARCH_MAX_RESULT=300;
let searchIndex=[];            // [{node, id, cat, name(lower), disp}]
let searchIndexing=false, searchIndexDone=false;
async function buildSearchIndex(){
  searchIndex=[]; searchIndexDone=false; searchIndexing=true;
  const flat=[];
  for(const {tree} of treeRoots){ (function rec(n){ if(n.localId!=null) flat.push(n); if(n.children) for(const c of n.children) rec(c); })(tree); }
  for(const n of flat) searchIndex.push({ node:n, id:n.localId, cat:(n.category||""), name:"", disp:"" });
  updateSearchInfo();
  for(let i=0;i<searchIndex.length;i+=SEARCH_BATCH){
    const slice=searchIndex.slice(i,i+SEARCH_BATCH);
    // 배치가 여러 모델에 걸칠 수 있으므로 모델별로 묶어 조회(localId 충돌 방지)
    const byModel=new Map();
    for(const e of slice){ const md=mdlOf(e.node); if(!byModel.has(md)) byModel.set(md,[]); byModel.get(md).push(e); }
    for(const [md, entries] of byModel){
      try{
        const data=await md.getItemsData(entries.map(e=>e.id),{attributesDefault:true});
        entries.forEach((e,k)=>{ const d=data&&data[k]; const nm=d?(V(d.Name)||V(d.ObjectType)||""):"";
          e.disp=nm||("#"+e.id); e.name=(nm||"").toLowerCase(); });
      }catch{ entries.forEach(e=>{ e.disp="#"+e.id; }); }
    }
    await new Promise(r=>setTimeout(r,0));      // 다음 배치 전 UI 양보
    updateSearchInfo();
    if(treeSearchTerm) runTreeSearch(treeSearchTerm);   // 인덱싱 중 입력했으면 결과 갱신
  }
  searchIndexing=false; searchIndexDone=true; updateSearchInfo();
}
function indexedCount(){ let n=0; for(const e of searchIndex) if(e.disp) n++; return n; }
function updateSearchInfo(){
  const el=$("treeSearchInfo"); if(!el) return;
  if(treeSearchTerm) return;                     // 검색 중엔 결과 문구가 우선
  if(searchIndexing){ el.classList.add("on"); el.textContent=`검색 인덱스 준비 중… ${indexedCount().toLocaleString()} / ${searchIndex.length.toLocaleString()}`; }
  else { el.classList.remove("on"); el.textContent=""; }
}
let treeSearchTerm="", searchTimer=null;
function runTreeSearch(term){
  const q=term.trim().toLowerCase();
  const tree=$("tree"), res=$("treeResults"), info=$("treeSearchInfo");
  if(!tree||!res) return;
  if(!q){ treeSearchTerm=""; tree.style.display=""; res.style.display="none"; res.innerHTML=""; updateSearchInfo(); return; }
  treeSearchTerm=q;
  const hits=[];
  for(const e of searchIndex){
    if(e.name.includes(q) || e.cat.toLowerCase().includes(q)){ hits.push(e); if(hits.length>=SEARCH_MAX_RESULT) break; }
  }
  tree.style.display="none"; res.style.display="block"; res.innerHTML="";
  info.classList.add("on");
  info.textContent = hits.length
    ? `검색 결과 ${hits.length}${hits.length>=SEARCH_MAX_RESULT?"+":""}개${searchIndexing?" (인덱싱 중…)":""}`
    : (searchIndexing? "인덱싱 중… 잠시 후 다시 시도" : "결과 없음");
  for(const e of hits) res.appendChild(renderSearchRow(e));
}
// 검색 결과 행(트리 행과 동일한 액션: 선택·줌·숨김·격리)
function renderSearchRow(e){
  const row=document.createElement("div"); row.className="trow"; row.style.paddingLeft="6px"; row._node=e.node;
  const lw=document.createElement("div"); lw.className="tlabelwrap";
  const nm=document.createElement("span"); nm.className="tlabel";
  const disp=e.disp||("#"+e.id), q=treeSearchTerm;
  const idx=disp.toLowerCase().indexOf(q);
  if(idx>=0){ nm.append(disp.slice(0,idx)); const mk=document.createElement("mark"); mk.textContent=disp.slice(idx,idx+q.length); nm.append(mk, disp.slice(idx+q.length)); }
  else nm.textContent=disp;
  const sub=document.createElement("span"); sub.className="tsub"; sub.textContent=e.cat||"";
  row._nm=nm; row._id=e.id; lw.append(nm,sub);
  const acts=document.createElement("div"); acts.className="tacts";
  const bZoom=document.createElement("span"); bZoom.className="tact"; bZoom.title="줌"; bZoom.innerHTML=TI_ZOOM;
  const bEye=document.createElement("span"); bEye.className="tact"; bEye.title="숨기기"; bEye.innerHTML=TI_EYE;
  const bIso=document.createElement("span"); bIso.className="tact"; bIso.title="하이라이트"; bIso.innerHTML=TI_FUNNEL;
  acts.append(bZoom,bEye,bIso); row.append(lw,acts); row._eye=bEye; row._iso=bIso;
  row.onclick=(ev)=>{ if(ev.target.closest(".tacts")) return; selectNode(e.node); };
  row.onmouseenter=()=>hoverNode(e.node); row.onmouseleave=()=>unhoverNode();
  bZoom.onclick=(ev)=>{ ev.stopPropagation(); zoomNode(e.node); };
  bEye.onclick=(ev)=>{ ev.stopPropagation(); toggleHideNode(e.node); };
  bIso.onclick=(ev)=>{ ev.stopPropagation(); toggleIsolateNode(e.node); };
  updateRowState(row);
  return row;
}
if($("treeSearch")){
  const inp=$("treeSearch"), wrap=$("treeSearchWrap");
  inp.addEventListener("input", ()=>{
    wrap.classList.toggle("has", !!inp.value);
    if(searchTimer) clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>runTreeSearch(inp.value), 140);   // 디바운스
  });
  inp.addEventListener("keydown", (e)=>{ if(e.key==="Escape"){ inp.value=""; wrap.classList.remove("has"); runTreeSearch(""); inp.blur(); } });
  $("treeSearchClear").onclick=()=>{ inp.value=""; wrap.classList.remove("has"); runTreeSearch(""); inp.focus(); };
}

// 자식을 페이지 단위로 렌더 + Name 배치 조회 + View More
function buildChildren(node, wrap, depth){
  const kids=node.children; let shown=0;
  const more=document.createElement("button"); more.className="tmore"; wrap.appendChild(more);
  const renderMore=()=>{ const batch=kids.slice(shown, shown+TREE_PAGE);
    batch.forEach(c=>wrap.insertBefore(renderNode(c,depth), more)); shown+=batch.length;
    fetchNames(batch); refreshTreeSel(); markSubtreeHidden(node);
    if(shown>=kids.length) more.remove(); else more.textContent=`더 보기 (${kids.length-shown})`; };
  more.onclick=(e)=>{ e.stopPropagation(); renderMore(); };
  renderMore();
}
function renderNode(node, depth){
  const li=document.createElement("div"); li.className="tnode"; node._li=li;
  const row=document.createElement("div"); row.className="trow"; row.style.paddingLeft=(4+depth*12)+"px"; row._node=node; li._row=row; node._row=row;
  const hasKids=node.children && node.children.length;
  const tog=document.createElement("span"); tog.className="ttog"; tog.textContent=hasKids?"▸":"";
  const lw=document.createElement("div"); lw.className="tlabelwrap";
  const nm=document.createElement("span"); nm.className="tlabel"; nm.textContent=node._fixedName||node.category||"객체";   // 임시 → fetchNames가 Name으로 교체(고정라벨은 유지)
  const sub=document.createElement("span"); sub.className="tsub"; sub.textContent = node.category||(hasKids?"컬렉션":"");   // 서브헤더 = 타입(카테고리)
  row._nm=nm; row._id=node.localId;
  lw.append(nm,sub);
  const acts=document.createElement("div"); acts.className="tacts";
  const bZoom=document.createElement("span"); bZoom.className="tact"; bZoom.title="줌"; bZoom.innerHTML=TI_ZOOM;
  const bEye=document.createElement("span"); bEye.className="tact"; bEye.title="숨기기"; bEye.innerHTML=TI_EYE;
  const bIso=document.createElement("span"); bIso.className="tact"; bIso.title="하이라이트"; bIso.innerHTML=TI_FUNNEL;
  acts.append(bZoom,bEye,bIso);
  const cnt=document.createElement("span"); cnt.className="tcount"; if(hasKids) cnt.textContent="("+node.children.length+")";
  row.append(tog,lw,acts,cnt); li.appendChild(row);
  row._eye=bEye; row._iso=bIso;

  let kidsWrap=null, open=false;
  li._setOpen=(want)=>{ if(!hasKids || open===want) return; open=want; tog.textContent=open?"▾":"▸"; kidsWrap.style.display=open?"block":"none";
    if(open && !kidsWrap.dataset.built){ buildChildren(node, kidsWrap, depth+1); kidsWrap.dataset.built="1"; } };
  if(hasKids){ kidsWrap=document.createElement("div"); kidsWrap.style.display="none"; li.appendChild(kidsWrap);
    tog.onclick=(e)=>{ e.stopPropagation(); li._setOpen(!open); }; }

  row.onclick=(e)=>{ if(e.target.closest(".tacts")||e.target.closest(".ttog")) return; selectNode(node); };
  row.onmouseenter=()=>hoverNode(node); row.onmouseleave=()=>unhoverNode();
  bZoom.onclick=(e)=>{ e.stopPropagation(); zoomNode(node); };
  bEye.onclick=(e)=>{ e.stopPropagation(); toggleHideNode(node); };
  bIso.onclick=(e)=>{ e.stopPropagation(); toggleIsolateNode(node); };
  updateRowState(row);
  return li;
}
function updateRowState(row){
  const node=row._node, id=node.localId;
  // 멀티모델: localId가 겹칠 수 있으므로(양 모델 IFCPROJECT=27 등) 선택 표시는 selModel 소속 노드에만
  row.classList.toggle("sel", id!=null && (selById.get(node._model||model)||[]).includes(id));
  const hidden=!!node._hidden;                        // O(1) — 플래그로 판정(서브트리 재계산 X)
  row.classList.toggle("dim", hidden);
  if(row._eye){ row._eye.innerHTML=hidden?TI_EYEOFF:TI_EYE; row._eye.classList.toggle("on",hidden); }
  if(row._iso) row._iso.classList.toggle("on", isolatedNode===node);
}
// 트리 + 검색 결과의 모든 행(상태 갱신 공용 대상)
function allTreeRows(){ const out=[]; for(const id of ["tree","treeResults"]){ const el=$(id); if(el) out.push(...el.querySelectorAll(".trow")); } return out; }
function refreshTreeSel(){ allTreeRows().forEach(r=>{ const n=r._node; const id=n&&n.localId; r.classList.toggle("sel", id!=null && (selById.get(n._model||model)||[]).includes(id)); }); }
// 서브트리 _hidden 플래그 갱신 + 이미 만들어진 행만 시각 갱신(O(subtree), 액션당 1회)
function setSubtreeHidden(node, val){ node._hidden=val; if(node._row) updateRowState(node._row); if(node.children) for(const c of node.children) setSubtreeHidden(c,val); }
function markSubtreeHidden(node){ if(node._row) updateRowState(node._row); if(node.children) for(const c of node.children){ if(c._li) markSubtreeHidden(c); } }

async function selectNode(node){
  activeModel = mdlOf(node);                    // 이 노드가 속한 모델을 선택/속성 대상으로
  const ids = nodeIds(node); if(!ids.length){ await clearSel(); return; }
  const cap = ids.slice(0, MAX_SEL);
  selPointMap.clear();
  // 컨테이너 노드(자체 localId + 자식 보유: IFCPROJECT/SITE/BUILDING/STOREY 등)
  //  → 3D는 하위 전체 하이라이트, 사이드바는 그 컨테이너 단일 속성(구버전 Speckle 방식)
  const isContainer = node.localId!=null && node.children && node.children.length>0;
  await applySelection(cap, node.localId!=null?node.localId:cap[cap.length-1], isContainer?node.localId:null);
}
async function zoomNode(node){
  const ids=nodeIds(node); if(!ids.length){ fitAll(); return; }
  try{ const boxes=await mdlOf(node).getBoxes(ids); const bb=new THREE.Box3(); let any=false;
    for(const b of boxes){ if(b&&b.min&&isFinite(b.min.x)){ bb.expandByPoint(b.min); bb.expandByPoint(b.max); any=true; } }
    if(any) frameBox(bb); else fitAll();
  }catch{ fitAll(); }
}
async function toggleHideNode(node){
  activeModel = mdlOf(node);
  const ids=nodeIds(node); if(!ids.length) return;
  const willHide = !node._hidden;
  if(willHide) await hideElems(ids); else await showElems(ids);
  setSubtreeHidden(node, willHide); refreshActions();
}
async function toggleIsolateNode(node){
  activeModel = mdlOf(node);
  const ids=nodeIds(node); if(!ids.length) return;
  if(isolatedNode!==node){ await isolateOn(ids); isolatedNode=node; }   // 격리 ON(isolateOff가 node를 null로 → 순서 주의)
  else { await isolateOff(); }
  refreshActions(); allTreeRows().forEach(updateRowState);
}
// 호버 하이라이트(별도 레이어) — 얕은 id만, 디바운스
let hoverTimer=null, hoverActive=false, hoverModel=null;
function hoverNode(node){ if(hoverTimer) clearTimeout(hoverTimer);
  hoverTimer=setTimeout(async()=>{ const ids=shallowIds(node); if(!ids.length) return;
    hoverModel=mdlOf(node);
    try{ await hoverModel.highlight(ids,{color:HOVER}); hoverActive=true; dirty=true; }catch{} }, 45); }
function unhoverNode(){ if(hoverTimer){ clearTimeout(hoverTimer); hoverTimer=null; }
  if(hoverActive){ hoverActive=false; const hm=hoverModel||model; (async()=>{ try{ await hm.resetHighlight(); }catch{} dirty=true; })(); } }   // 선택은 오버레이(독립 레이어)라 재적용 불필요
// 모두 펼치기(레벨별 cascade, 4000행 상한) / 모두 접기
$("btnTreeExpand").onclick=()=>{ let guard=0; const step=()=>{ if(guard++>40) return;
  const closed=[...$("tree").querySelectorAll(".ttog")].filter(t=>t.textContent==="▸");
  if(!closed.length || $("tree").querySelectorAll(".trow").length>4000) return;
  closed.forEach(t=>t.click()); setTimeout(step,0); }; step(); };
$("btnTreeCollapse").onclick=()=>{ [...$("tree").querySelectorAll(".ttog")].filter(t=>t.textContent==="▾").reverse().forEach(t=>t.click()); };

// ── 툴바 ──
async function upd(){ nudge(); }   // 숨김·격리·복원·단면: 비블로킹(렌더 루프 burst가 정착, 대형 블록 해소)
// 전체보기: 브라우저 전체화면(F11) 토글 — 리사이즈 핸들러가 캔버스를 자동 정렬
function toggleFullscreen(){
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
  if(!fsEl){
    const el=document.documentElement, req=el.requestFullscreen||el.webkitRequestFullscreen||el.msRequestFullscreen;
    if(req){ const r=req.call(el); if(r&&r.catch) r.catch(()=>{}); }
  } else {
    const ex=document.exitFullscreen||document.webkitExitFullscreen||document.msExitFullscreen;
    if(ex){ const r=ex.call(document); if(r&&r.catch) r.catch(()=>{}); }
  }
}
$("btnFit").onclick   = toggleFullscreen;
document.addEventListener("fullscreenchange", ()=>{ $("btnFit").classList.toggle("on", !!document.fullscreenElement); dirty=true; });
document.addEventListener("webkitfullscreenchange", ()=>{ $("btnFit").classList.toggle("on", !!document.webkitFullscreenElement); dirty=true; });
// ── 라이트/다크 모드 토글 ──────────────────────────────────────────────
const THEME_BG={ dark:0x0c1016, light:0xdfe4ec };   // 3D 캔버스 배경(라이트=부드러운 밝은 회색: 흰 표면 대비 유지)
function applyTheme(theme){
  const light = theme==="light", root=document.documentElement;
  if(light) root.setAttribute("data-theme","light"); else root.removeAttribute("data-theme");
  const bt=$("btnTheme"); if(bt){ bt.querySelector(".ic-moon").style.display=light?"none":""; bt.querySelector(".ic-sun").style.display=light?"":"none"; bt.classList.toggle("on",light); }
  if(scene) scene.background=new THREE.Color(light?THEME_BG.light:THEME_BG.dark);
  rebuildCubeTheme(light);   // ViewCube 톤 테마 반영
  if(secStyle==="plan" && planGrid) applyPlanCut(false);   // 평면도 그리드 색 테마 반영(카메라 고정)
  try{ localStorage.setItem("bplusTheme", theme); }catch{}
  dirty=true;
}
$("btnTheme").onclick = ()=> applyTheme(document.documentElement.getAttribute("data-theme")==="light" ? "dark" : "light");
// 저장된 라이트 테마 적용은 ViewCube 초기화 이후에(초기 TDZ 방지) → initViewCube 뒤에서 호출
$("sbClose").onclick  = ()=> clearSel();

// ── 좌측 슬라이드 패널 (모델 / 객체탐색) — Controls.vue activeControl 방식 ──
let activeControl = "";   // "models" | "explorer" | ""
function setPanel(which){
  activeControl = (activeControl===which) ? "" : which;
  const p=$("panel");
  if(!activeControl){ p.classList.add("hidden"); }
  else {
    $("panelModels").style.display = activeControl==="models"?"flex":"none";
    $("treeWrap").style.display    = activeControl==="explorer"?"block":"none";
    setTxt("panelTitle", activeControl==="models"?"모델":"객체탐색");
    p.classList.remove("hidden");
  }
  $("btnModels").classList.toggle("on", activeControl==="models");
  $("btnExplorer").classList.toggle("on", activeControl==="explorer");
  document.documentElement.classList.toggle("panel-open", !!activeControl);   // 모바일에서 ViewCube 가림 방지
  syncSidebarWidth();                                                        // 패널 폭 변화 → 큐브/하단바 재배치
}
$("btnModels").onclick   = ()=> setPanel("models");
$("btnExplorer").onclick = ()=> setPanel("explorer");
$("panelClose").onclick  = ()=> setPanel("");

// 사이드바가 차지하는 폭을 CSS 변수(--sb-w)로 노출 → ViewCube·상태바가 가리지 않도록 왼쪽으로 밀림.
//  (열림/닫힘·드래그 리사이즈·창 크기 변경을 ResizeObserver로 일괄 추적)
function syncSidebarWidth(){
  const sb=$("sidebar"); if(!sb) return;
  const mobile = window.matchMedia("(max-width:600px)").matches;   // 모바일은 하단 시트 → 가로 오프셋 불필요
  const shown = getComputedStyle(sb).display!=="none";
  const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--gap")) || 12;
  // 모바일 하단 시트가 좌측 세로 툴바를 덮지 않도록 툴바 높이를 CSS에 전달한다
  const cb=$("ctrlbar");
  if(cb) document.documentElement.style.setProperty("--ctrl-h", Math.round(cb.getBoundingClientRect().height)+"px");
  const w = (!mobile && shown) ? Math.round(sb.getBoundingClientRect().width) + gap : 0;
  document.documentElement.style.setProperty("--sb-w", w+"px");
  document.documentElement.classList.toggle("sb-open", shown);   // 모바일 하단 시트 대응(상태바 숨김 등)
  // 사이드바를 뺀 가용 폭이 좁으면 하단 바 2개(HUD+상태)가 겹친다 → 부가 정보인 HUD를 접는다.
  //  겹침 임계: 중앙 HUD(≈174px)와 우측 상태바(≈301px)가 나란히 들어가려면 가용 폭 ≈810px 필요
  document.documentElement.classList.toggle("narrow-bar", (window.innerWidth - w) < 820);
  // ViewCube가 좌측 패널과 겹칠 공간밖에 없으면 숨긴다(패널+사이드바 동시 열림 등)
  const vc=$("viewcube"), pnl=$("panel");
  if(vc){
    const cw=vc.getBoundingClientRect().width || 104;
    const cubeLeft = window.innerWidth - w - gap - cw;                     // 큐브가 놓일 좌측 끝
    const panelRight = (pnl && !pnl.classList.contains("hidden")) ? pnl.getBoundingClientRect().right : 0;
    document.documentElement.classList.toggle("no-cube", cubeLeft < panelRight + 8);
  }
}
if(window.ResizeObserver){ const ro=new ResizeObserver(syncSidebarWidth); ro.observe($("sidebar")); }
new MutationObserver(syncSidebarWidth).observe($("sidebar"), {attributes:true, attributeFilter:["style"]});
addEventListener("resize", syncSidebarWidth);
syncSidebarWidth();

// ── 우측 사이드바 리사이즈 (ViewerSidebar 좌측 핸들 드래그) ──
(function(){
  const sb=$("sidebar"), h=$("sbResize"); let dragging=false, startX=0, startW=0;
  h.addEventListener("mousedown",(e)=>{ e.preventDefault(); dragging=true; startX=e.clientX; startW=sb.getBoundingClientRect().width; document.body.style.userSelect="none"; });
  window.addEventListener("mousemove",(e)=>{ if(!dragging)return; const w=startW+(startX-e.clientX); sb.style.width=Math.max(330, Math.min(w, window.innerWidth*0.75))+"px"; });
  window.addEventListener("mouseup",()=>{ if(dragging){ dragging=false; document.body.style.userSelect=""; } });
})();

// 선택(다중) 요소로 줌 (Speckle zoomExtentsOrSelection)
$("btnZoomSel").onclick = async()=>{ await flyToSelected(); };
async function flyToSelected(){
  if(!selectedIds.length){ fitAll(); return; }
  const bb=new THREE.Box3(); let c=null, spread=0;
  // 1) 선택 객체 전체 박스(getBoxes, 모델별) — 멀티모델 선택도 전체가 화면에 담김
  try{ let any=false;
    for(const [md, ids] of selById){ const boxes=await md.getBoxes(ids);
      for(const b of boxes){ if(b&&b.min&&isFinite(b.min.x)){ bb.expandByPoint(b.min); bb.expandByPoint(b.max); any=true; } } }
    if(any){ c=bb.getCenter(new THREE.Vector3()); spread=bb.getSize(new THREE.Vector3()).length(); }
  }catch{}
  // 2) 폴백: getBoxes가 NaN이면 raycast 히트 지점(트리 선택 등 지점 없으면 아래 fitAll)
  if(!c){ const pts=[]; for(const id of selectedIds){ const pt=selPointMap.get(id); if(pt) pts.push(pt); }
    if(pts.length){ bb.makeEmpty(); for(const pt of pts) bb.expandByPoint(pt); c=bb.getCenter(new THREE.Vector3()); spread=bb.getSize(new THREE.Vector3()).length(); } }
  if(!c || !isFinite(c.x)){ fitAll(); return; }   // 위치를 못 구하면 전체보기(깨진 위치 방지)
  // 박스가 화면에 담기도록 거리 계산(fov 기반 + 여유), 너무 가깝지 않게 최소 거리
  const boxR = spread*0.5;
  let dist = Math.max(fitDist(boxR, 1.4), sizeLen*0.03);
  const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
  if(dir.lengthSq()<1e-9) dir.set(1,0.8,1); dir.normalize();
  camera.position.copy(c).addScaledVector(dir, dist);
  controls.target.copy(c);
  camera.near=Math.max(dist*0.02,0.01); camera.far=dist + sizeLen*2.5; camera.updateProjectionMatrix();
  controls.update(); syncZoom(); dirty=true;
}

// ── 표시 모드(단일 진실 소스) ────────────────────────────────────────
// viewMode: "normal" | "xray" | "wire". 투시/와이어가 서로 배타이므로 하나의 상태로 관리 →
// 두 버튼의 on/off·opacity·엣지가 절대 desync 되지 않음(둘 다 해제 시 반드시 normal).
let viewMode = "normal";
let surfaceOpacity=1;   // 표면 목표 불투명도 — fragments setOpacity(79k, ~350ms/회) 대신 "재질 직접 제어"로 즉시 적용(먹통 근본 해결)
// 60개 배칭 메시 재질에 opacity 직접 적용(워커 없음, 즉시). 원래 opacity 저장 → 일반 모드는 원복(유리 등 반투명 유지).
function applySurfaceOpacity(){
  if(!model) return; const v=surfaceOpacity;
  for(const md of allModels()){ md.object.traverse(o=>{ if(o.isMesh){ const ms=Array.isArray(o.material)?o.material:[o.material];
    for(const m of ms){ if(!m) continue;
      if(m.userData._oOp===undefined){ m.userData._oOp=m.opacity; m.userData._oTr=m.transparent; }
      let op, tr;
      if(v>=1){ op=m.userData._oOp; tr=m.userData._oTr; }         // 일반: 원래 재질값 복원
      else { op=Math.min(v, m.userData._oOp); tr=true; }          // 투시: 더 투명하게
      if(m.transparent!==tr){ m.transparent=tr; m.depthWrite=!tr; m.needsUpdate=true; }
      m.opacity=op;
      // fragments ShaderMaterial은 material.opacity를 무시하고 alpha=mix(lodOpacity,highlightOpacity,vHighlight)로 계산
      // → opacity만 바꾸면 셰이더 메시(난간 등)는 불투명하게 남는다. lodOpacity를 직접 조정해야 투시가 먹힘.
      if(m.isShaderMaterial && m.uniforms && m.uniforms.lodOpacity){
        if(m.userData._oLod===undefined) m.userData._oLod=m.uniforms.lodOpacity.value;
        m.uniforms.lodOpacity.value = (v>=1) ? (m.userData._oLod ?? 1) : Math.min(v, m.userData._oLod ?? 1);
      }
    } } }); }
}
// 모드 적용(즉시): 와이어=표면 통째 숨김(model.object.visible)+엣지 → 진짜 와이어프레임 / 투시=표면 반투명 / 일반=불투명
function setViewMode(mode){
  viewMode=mode; uiMode=mode; xrayOn=(mode==="xray"); wireOn=(mode==="wire");
  $("btnXray").classList.toggle("on", xrayOn);
  $("btnWire").classList.toggle("on", wireOn);
  if(mode==="wire"){ for(const md of allModels()) md.object.visible=false; surfaceOpacity=1; }   // 표면 숨김(즉시) → 엣지만 = 와이어프레임
  else { for(const md of allModels()) md.object.visible=true; surfaceOpacity=(mode==="xray")?0.18:1; applySurfaceOpacity(); }
  for(const g of allEdgeGroups()) g.visible = (mode!=="xray");   // 투시만 엣지 off (와이어=엣지 표시=와이어프레임)
  dirty=true;
}
// 디바운스: 빠른 반복 클릭 시 버튼은 즉시 반영하되, 무거운 setOpacity는 마지막 상태 1회만 적용(먹통 방지)
let uiMode="normal", viewModeTimer=null;
function toggleMode(m){
  uiMode = (uiMode===m) ? "normal" : m;
  $("btnXray").classList.toggle("on", uiMode==="xray");   // 즉시 시각 반영(반응성)
  $("btnWire").classList.toggle("on", uiMode==="wire");
  if(viewModeTimer) clearTimeout(viewModeTimer);
  viewModeTimer=setTimeout(()=>{ viewModeTimer=null; setViewMode(uiMode); }, 160);
}
// 와이어프레임: 표면 옅게 + 외곽선 제거. 클릭 시 wire↔normal 토글.
$("btnWire").onclick = ()=> toggleMode("wire");
// ── 요소별 엣지 가시성 (정밀, 다중) ────────────────────────────────────
// 엣지 오버레이의 정점별 aHidden(0/1)을 요소 범위 단위로 갱신 → 숨긴 요소의 엣지만 사라지고
// 나머지 요소는 엣지 유지. localId(=expressID) → {start,count} 매핑은 loadEdges에서 구성.
function setElemsEdgeHidden(ids, hidden, md){
  const s=edgeStates.get(md||model); if(!s || !ids.length) return;
  for(const id of ids){ const r=s.rangeMap.get(id); if(r) s.hidden.fill(hidden?1:0, r.start, r.start+r.count); }
  s.hiddenAttr.needsUpdate=true; dirty=true;
}
function showAllEdges(){ for(const s of edgeStates.values()){ if(s.hidden){ s.hidden.fill(0); s.hiddenAttr.needsUpdate=true; } } dirty=true; }
function isolateEdges(keepIds, md){ // md 모델에서 keepIds만 엣지 표시, 나머지 숨김
  const s=edgeStates.get(md||model); if(!s) return;
  s.hidden.fill(1);
  for(const id of keepIds){ const r=s.rangeMap.get(id); if(r) s.hidden.fill(0, r.start, r.start+r.count); }
  s.hiddenAttr.needsUpdate=true; dirty=true;
}
// ── 통합 가시성 상태(숨김·격리 공통) ─────────────────────────────────────
// hiddenSet: 권위 있는 "숨긴 요소" 집합(사이드바+트리 공유). isoActive/isoKeepIds: 격리 모드.
// 렌더된 트리 행의 숨김 시각을 hiddenSet 기준으로 동기화(리프 노드 기준).
function refreshTreeHidden(){
  allTreeRows().forEach(row=>{ const node=row._node; if(!node) return;
    if(node.localId!=null) node._hidden = hiddenOf(node._model).has(node.localId);
    updateRowState(row); });
}
async function hideElems(ids){ if(!ids.length) return; clearSelOverlay(); const md=activeModel||model; const hs=hiddenOf(md); ids.forEach(id=>hs.add(id)); try{ await md.setVisible(ids,false); }catch{} setElemsEdgeHidden(ids,true,md); await upd(); }
async function showElems(ids){ if(!ids.length) return; clearSelOverlay(); const md=activeModel||model; const hs=hiddenOf(md); ids.forEach(id=>hs.delete(id));
  // 격리 중이면 keep에 없는 요소는 계속 숨김 유지
  const toShow = isoActive ? ids.filter(id=>isoKeepIds.includes(id)) : ids;
  try{ if(toShow.length) await md.setVisible(toShow,true); }catch{} setElemsEdgeHidden(toShow,false,md); await upd(); }
let isoModel=null;   // 격리 중인 대상 모델(off 시 이 모델만 아이템 가시성 복원)
// keep: localId[] (단일모델, activeModel 기준) 또는 Map<model, localId[]> (멀티모델)
async function isolateOn(keep){
  clearSelOverlay();                  // 스테일 참조 방지(setVisible로 타일 교체됨) — 정착 후 재빌드
  if(isoActive) await isolateOff();   // 격리는 항상 하나만 — 기존 격리 먼저 완전 해제
  const keepMap = (keep instanceof Map) ? keep : new Map([[activeModel||model, (keep||[]).slice()]]);
  isoActive=true; isoKeepMap=keepMap; isoKeepIds=[...keepMap.values()].flat();
  showAllEdges();
  for(const md of allModels()){
    const s=edgeStates.get(md); const keepIds=keepMap.get(md);
    if(!keepIds || !keepIds.length){ md.object.visible=false; if(s&&s.group) s.group.visible=false; continue; }  // 유지대상 없는 모델 = 통째 숨김
    md.object.visible=true; if(s&&s.group) s.group.visible=(!xrayOn);
    const hs=hiddenOf(md); const vis=keepIds.filter(id=>!hs.has(id));   // keepIds만(숨김셋은 계속 숨김)
    try{ await md.setVisible(undefined,false); if(vis.length) await setVisibleChunked(md, vis, true); }catch{}
    isolateEdges(vis, md);
  }
  isoModel = [...keepMap.keys()][0] || activeModel || model;
  await upd();
}
async function isolateOff(){
  clearSelOverlay();
  isoActive=false; isolatedNode=null;
  const km=isoKeepMap; isoKeepMap=new Map(); isoKeepIds=[]; isoModel=null;
  for(const md of allModels()){
    const s=edgeStates.get(md);
    if(km.has(md)){ const hs=hiddenOf(md); try{ await md.setVisible(undefined,true); if(hs.size) await md.setVisible([...hs],false); }catch{} }  // 아이템 격리됐던 모델 복원
    md.object.visible=true; if(s&&s.group) s.group.visible=(!xrayOn);   // 통째 숨겨졌던 모델도 복원
  }
  showAllEdges();
  for(const m2 of allModels()){ const h=hiddenOf(m2); if(h.size) setElemsEdgeHidden([...h],true,m2); }
  await upd();
}
// 선택 요소(다중) 숨기기/보이기 토글 (Speckle VisibilityButton)
$("btnHide").onclick  = async()=>{ if(!selectedIds.length)return;
  const doHide=!selAllHidden(); for(const [md,ids] of selById){ activeModel=md; if(doHide) await hideElems(ids.slice()); else await showElems(ids.slice()); }
  refreshActions(); refreshTreeHidden(); };
// 선택 요소(다중) 하이라이트(격리)/해제 토글 (Speckle IsolateButton)
$("btnIso").onclick   = async()=>{ if(!selectedIds.length)return;
  if(selIsIsolated()) await isolateOff(); else await isolateOn(new Map(selById));
  refreshActions(); allTreeRows().forEach(updateRowState); };
// 투시(X-ray): 전체 표면 반투명 + 외곽선 제거, 선택 요소는 불투명. 클릭 시 xray↔normal 토글.
$("btnXray").onclick  = ()=> toggleMode("xray");
// 필터 초기화 (Speckle resetFilters): 숨김·격리·투시·와이어·엣지숨김을 모두 해제.
// 카메라·선택·단면·측정은 유지(초기화 버튼과 구분). → 투시/와이어 stuck 상태도 확실히 정리.
// 필터(숨김·격리·투시·와이어·분해) 활성 여부 → HUD의 '필터 초기화' 버튼 노출 판단
function filtersActive(){
  return xrayOn || wireOn || uiMode==="xray" || uiMode==="wire" || isoActive || (anyHiddenCount()>0);
}
$("btnFilterReset").onclick = async()=>{
  clearSelOverlay();                                                   // 스테일 참조 방지 — 복원 후 재빌드
  isoActive=false; isoKeepIds=[]; isolatedNode=null; isoModel=null;   // 격리 상태 해제(전 모델 복원 위해)
  for(const md of allModels()){
    md.object.visible=true;
    const hs=hiddenOf(md);
    // 전체 표시 + 숨김ID 명시 복원(extra 모델은 setVisible(undefined)만으론 복원 안 되는 경우 대비)
    try{ await md.setVisible(undefined,true); if(hs.size) await md.setVisible([...hs],true); }catch{}
    const s=edgeStates.get(md); if(s&&s.group) s.group.visible=true;
  }
  resetTreeState();                                   // 숨김셋·격리·트리 상태 초기화 + refreshActions
  showAllEdges();                                     // 정밀 외곽선 전체 복원
  await setViewMode("normal");                         // 투시/와이어 OFF + opacity 원복 + 버튼 동기화
  await upd();                                         // fragments 가시성 변경을 렌더에 반영(flush)
  if(selById.size){ try{ await rebuildSelOverlay(); }catch{} }   // 선택 강조 오버레이 재빌드(가시성 복원 후 새 타일 반영)
  $("btnFilterReset").classList.remove("show");
  setTxt("status","필터 초기화됨");
};
// ── 단면 자르기 (공통) ────────────────────────────────────────────────
const secLineMat=new THREE.LineBasicMaterial({ color:0x5b8cff, transparent:true, depthTest:false });
// 모델(표면+엣지)에만 로컬 클리핑 적용 → 기즈모/단면 시각은 잘리지 않음(전역 clippingPlanes 미사용)
function applySecClip(on){
  const planes = on ? secClipPlanes : [];
  // 멀티: 단면 클립을 모든 모델 재질 + 모든 엣지 재질에 적용(어느 모델에 단면 박스가 있든 잘리도록)
  for(const md of allModels()){
    md.object.traverse(o=>{ if(o.isMesh){ const ms=Array.isArray(o.material)?o.material:[o.material];
      for(const m of ms){ if(!m) continue;
        const had=(m.clippingPlanes&&m.clippingPlanes.length)?1:0;
        m.clippingPlanes=planes;
        if(had!==(planes.length?1:0)) m.needsUpdate=true;   // 평면 개수 변화 시에만 셰이더 재컴파일
      } } });
  }
  for(const s of edgeStates.values()){
    const ls=s.group&&s.group.children[0]; const em=ls&&ls.material; if(!em) continue;
    const had=(em.clippingPlanes&&em.clippingPlanes.length)?1:0; em.clippingPlanes=planes; if(had!==(planes.length?1:0)) em.needsUpdate=true;
  }
  // 선택 오버레이도 동일하게 잘리도록
  { const had=(selOverlayMat.clippingPlanes&&selOverlayMat.clippingPlanes.length)?1:0; selOverlayMat.clippingPlanes=planes; if(had!==(planes.length?1:0)) selOverlayMat.needsUpdate=true; }
}

// 현재 선택 객체들의 AABB(THREE.Box3) — 없거나 실패 시 null (fragments getBoxes 사용)
async function selectionAABB(){
  if(!selectedIds.length) return null;
  try{
    const bb=new THREE.Box3(); let any=false;
    for(const [md, ids] of selById){ const boxes=await md.getBoxes(ids);
      for(const b of boxes){ if(b&&b.min&&isFinite(b.min.x)){ bb.expandByPoint(b.min); bb.expandByPoint(b.max); any=true; } } }
    if(any && isFinite(bb.min.x)) return bb;
  }catch{}
  return null;
}
// ── 신버전(회전형): Speckle 새 SectionTool 이식 — OBB + 이동·회전 기즈모(local) + 면 리사이즈 ──
// OBB 변환행렬: compose(center, quat, half*2). 단위큐브(±0.5)를 이 행렬로 변환하면 실제 박스가 됨.
function obbMatrix(){ return new THREE.Matrix4().compose(secObb.center, secObb.quat, new THREE.Vector3().copy(secObb.half).multiplyScalar(2)); }
// 6개 클리핑 평면 = 단위큐브 로컬 평면을 OBB 행렬로 변환(Speckle updatePlanes와 동일)
function updateObbPlanes(){
  if(!secObb) return; const m=obbMatrix();
  for(let k=0;k<6;k++) secObbPlanes[k].copy(OBB_LOCAL_PLANES[k]).applyMatrix4(m);
  dirty=true;
}
// 시각(박스 외곽선) + 히트메시(면 피킹) + 기즈모 앵커를 OBB에 맞춰 갱신(Speckle updateVisual)
function updateObbVisual(){
  if(!secObb) return;
  const half2=new THREE.Vector3().copy(secObb.half).multiplyScalar(2);
  if(secObbBox){ secObbBox.position.copy(secObb.center); secObbBox.quaternion.copy(secObb.quat); secObbBox.scale.copy(half2); }
  if(secObbHit){ secObbHit.position.copy(secObb.center); secObbHit.quaternion.copy(secObb.quat); secObbHit.scale.copy(half2); }
  if(secObbAnchor){ secObbAnchor.position.copy(secObb.center); secObbAnchor.quaternion.copy(secObb.quat); }
}
function obbOn(targetBB){
  const bb = targetBB ? targetBB.clone() : (box ? box.clone() : new THREE.Box3(center.clone().subScalar(sizeLen*0.5), center.clone().addScalar(sizeLen*0.5)));
  const pad=(bb.getSize(new THREE.Vector3()).length()||sizeLen)*0.01; bb.min.subScalar(pad); bb.max.addScalar(pad);
  secObb={ center:bb.getCenter(new THREE.Vector3()), half:bb.getSize(new THREE.Vector3()).multiplyScalar(0.5), quat:new THREE.Quaternion() };
  secClipPlanes=secObbPlanes;
  // 단위큐브(크기1) 외곽선 + 히트메시 — position/quaternion/scale로 OBB 반영
  secObbBox=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1,1,1)), secLineMat); secObbBox.renderOrder=6; secObbBox.frustumCulled=false; scene.add(secObbBox);
  secObbHit=new THREE.Mesh(new THREE.BoxGeometry(1,1,1), new THREE.MeshBasicMaterial({ visible:false })); secObbHit.frustumCulled=false; scene.add(secObbHit);
  // 이동·회전 기즈모(Speckle: 같은 앵커에 부착, space='local')
  secObbAnchor=new THREE.Object3D(); scene.add(secObbAnchor);
  updateObbVisual(); updateObbPlanes(); applySecClip(true);
  secObbTCtl=new TransformControls(camera, renderer.domElement); secObbTCtl.setMode("translate"); secObbTCtl.space="local"; secObbTCtl.setSize(0.9);  secObbTCtl.attach(secObbAnchor);
  secObbRCtl=new TransformControls(camera, renderer.domElement); secObbRCtl.setMode("rotate");    secObbRCtl.space="local"; secObbRCtl.setSize(1.15); secObbRCtl.attach(secObbAnchor);
  const onChange=()=>{ if(!secObb) return; secObb.center.copy(secObbAnchor.position); secObb.quat.copy(secObbAnchor.quaternion); updateObbPlanes(); updateObbVisual(); };
  for(const g of [secObbTCtl,secObbRCtl]){
    g.addEventListener("change", onChange);
    // Speckle draggingHandler: 한 기즈모 드래그 시작 시 다른 기즈모 detach → 겹침 회전/이동 혼입 방지
    g.addEventListener("dragging-changed", (e)=>{
      controls.enabled=!e.value;
      const other = g===secObbTCtl ? secObbRCtl : secObbTCtl;
      if(e.value) other.detach(); else other.attach(secObbAnchor);
    });
    scene.add(g.getHelper ? g.getHelper() : g);
  }
}
function obbOff(){
  for(const g of [secObbTCtl,secObbRCtl]){ if(g){ g.detach(); const h=g.getHelper?g.getHelper():g; if(h.parent)h.parent.remove(h); g.dispose(); } }
  secObbTCtl=null; secObbRCtl=null;
  for(const o of [secObbBox,secObbHit]){ if(o){ scene.remove(o); if(o.geometry)o.geometry.dispose(); if(o.material&&o.material.dispose)o.material.dispose(); } }
  if(secObbAnchor){ scene.remove(secObbAnchor); secObbAnchor=null; }
  secObbBox=null; secObbHit=null; secObb=null; secObbFaceDrag=null;
}
// OBB 면 리사이즈(회전 반영): 면 클릭 → 그 로컬축(회전 적용) 방향으로 드래그, 반대 면 고정한 채 단면 이동
function pickObbFace(cx,cy){
  if(secStyle!=="plane"||!secObbHit) return null;
  const rect=dom.getBoundingClientRect();
  secRay.setFromCamera(new THREE.Vector2(((cx-rect.left)/dom.clientWidth)*2-1, -((cy-rect.top)/dom.clientHeight)*2+1), camera);
  const hit=secRay.intersectObject(secObbHit,false)[0];
  if(!hit) return null;
  const n=hit.face.normal;   // 로컬 단위큐브 법선(±축)
  const axis = Math.abs(n.x)>0.5?'x':Math.abs(n.y)>0.5?'y':'z';
  const side = (axis==='x'?n.x:axis==='y'?n.y:n.z)>0?1:-1;
  return { axis, side };
}
function startObbFaceDrag(f, cx, cy){
  const li = f.axis==='x'?0:f.axis==='y'?1:2;
  const axisDir=new THREE.Vector3(li===0?1:0, li===1?1:0, li===2?1:0).applyQuaternion(secObb.quat).normalize();  // 회전된 월드 축
  secObbFaceDrag={ axis:f.axis, side:f.side, axisDir,
    startT:closestAxisT(cx,cy,secObb.center,axisDir),
    startCenter:secObb.center.clone(), startHalf:secObb.half[f.axis] };
  controls.enabled=false;
}
function dragObbFace(cx,cy){
  if(!secObbFaceDrag) return; const {axis,side,axisDir,startT,startCenter,startHalf}=secObbFaceDrag;
  const t=closestAxisT(cx,cy,secObb.center,axisDir);
  // 축 위 좌표(월드): centerProj ± half. 반대 면 고정, 드래그 면만 이동.
  const centerProj=startCenter.dot(axisDir);
  const fixedPos=centerProj - side*startHalf;         // 반대 면(고정)
  let newPos=centerProj + side*startHalf + (t-startT); // 드래그 면 새 위치
  const gap=(secObb.half.length()||sizeLen)*0.02;
  if(side>0) newPos=Math.max(fixedPos+gap,newPos); else newPos=Math.min(fixedPos-gap,newPos);
  const newHalf=Math.abs(newPos-fixedPos)*0.5, newCenterProj=(newPos+fixedPos)*0.5;
  secObb.half[axis]=newHalf;
  secObb.center.copy(startCenter).addScaledVector(axisDir, newCenterProj-centerProj);
  updateObbPlanes(); updateObbVisual();
}
function endObbFaceDrag(){ secObbFaceDrag=null; controls.enabled=true; }

// ── 구버전(박스): 축정렬 6면 박스 + 면 드래그로 리사이즈 ──────────────────
// 카메라 광선과 축선의 최근접 파라미터(면 드래그 리사이즈용) — 회전형 OBB 면 드래그에서 사용
function closestAxisT(cx,cy, anchor, axisDir){
  const rect=dom.getBoundingClientRect();
  secRay.setFromCamera(new THREE.Vector2(((cx-rect.left)/dom.clientWidth)*2-1, -((cy-rect.top)/dom.clientHeight)*2+1), camera);
  const p1=secRay.ray.origin, d1=secRay.ray.direction, r=new THREE.Vector3().subVectors(p1,anchor);
  const a=d1.dot(d1), bq=d1.dot(axisDir), c=axisDir.dot(axisDir), d=d1.dot(r), e=axisDir.dot(r), denom=a*c-bq*bq;
  return Math.abs(denom)<1e-9 ? -e/c : (a*e-bq*d)/denom;
}

// ── 평면도(bimcamel식): 건물 층 표고에서 수평 단면 + TOP 뷰 ──────────────────
// IFC 표고 → world Y 매핑: world.y = elevation + (center.y - modelOrigin[1])  (측정 좌표계로 검증됨)
function planVerticalOffset(){ const md=secModel||model; const b=secBoxOf(); const c=b.getCenter(new THREE.Vector3()); const o=originOf(md); return o ? (c.y - o[1]) : c.y; }
async function loadPlanLevels(){
  if(planLevelsCache) return planLevelsCache;
  const md=secModel||model;
  let raw=null; try{ raw=await md.getSpatialStructure(); }catch{ return planLevelsCache=[]; }
  const ids=[]; const walk=(n,pc)=>{ if(n.localId!=null && pc==="IFCBUILDINGSTOREY") ids.push(n.localId); for(const c of (n.children||[])) walk(c, n.category||pc); };
  walk(raw, raw.category);
  let data=null; try{ data=await md.getItemsData(ids,{attributesDefault:true}); }catch{}
  const off=planVerticalOffset();
  // 모델 Y 범위(밖은 좌표 기준용 가짜 층 → 제외)
  const sb=secBoxOf(); const sLen=sb.getSize(new THREE.Vector3()).length()||sizeLen;
  const yLo=sb.min.y-sLen*0.03, yHi=sb.max.y+sLen*0.03;
  const seen=new Map();   // 표고 중복 제거(여러 동에서 같은 층)
  ids.forEach((id,i)=>{ const d=data&&data[i]; if(!d) return; const elev=V(d.Elevation); const nm=V(d.Name)||`EL ${elev}`;
    if(elev==null||!isFinite(elev)) return; const wy=elev+off;
    if(wy<yLo||wy>yHi) return;   // 모델 범위 밖 층(EL0 좌표 등) 제외
    const key=Math.round(elev*100);
    if(!seen.has(key)) seen.set(key,{ elev:+elev, name:nm }); });
  planLevelsCache=[...seen.values()].sort((a,b)=>a.elev-b.elev);
  return planLevelsCache;
}
function renderPlanLevels(levels){
  const box=$("planLevels"); if(!box) return; box.innerHTML="";
  if(!levels.length){ box.innerHTML=`<div class="mhint">이 모델에 층(IFCBUILDINGSTOREY) 정보가 없습니다.</div>`; return; }
  levels.forEach((lv,i)=>{
    const btn=document.createElement("button"); btn.className="plvl"+(i===planCurIdx?" on":"");
    btn.innerHTML=`<span class="pn">${lv.name}</span><span class="pe">EL ${lv.elev}</span>`;
    btn.onclick=()=>{ planCurIdx=i; applyPlanCut(); renderPlanLevels(levels); };
    box.appendChild(btn);
  });
}
// 층 바닥 세계 Y에 2D 그리드 배치(top-down에서 방안지처럼 보임 · 팬/줌에 따라 이동)
function niceStep(x){ const p=Math.pow(10,Math.floor(Math.log10(x))); const n=x/p; return (n<1.5?1:n<3.5?2:n<7.5?5:10)*p; }
function buildPlanGrid(floorY){
  if(planGrid){ scene.remove(planGrid); planGrid.geometry.dispose(); planGrid.material.dispose(); planGrid=null; }
  const sb=secBoxOf(); const sc=sb.getCenter(new THREE.Vector3());
  const ext=Math.max(sb.max.x-sb.min.x, sb.max.z-sb.min.z)||sizeLen;
  const size=ext*2.6, step=niceStep(ext/22), div=Math.min(400, Math.max(4, Math.round(size/step)));
  const light=document.documentElement.getAttribute("data-theme")==="light";
  planGrid=new THREE.GridHelper(size, div, light?0x9aa8ba:0x44586b, light?0xc2ccd8:0x2c3946);   // 라이트: 밝은 회색 격자
  planGrid.material.transparent=true; planGrid.material.opacity=light?0.85:0.6; planGrid.material.depthWrite=false; planGrid.material.depthTest=false;
  planGrid.position.set(sc.x, floorY-ext*0.002, sc.z); planGrid.renderOrder=-1; planGrid.frustumCulled=false;   // 모델 뒤 배경 그리드
  scene.add(planGrid);
}
// reframe=true: 층 선택/진입 시 카메라를 위에서 프레이밍. false: 절단높이만 변경(카메라 고정).
function applyPlanCut(reframe=true){
  const levels=planLevelsCache; if(!levels||!levels.length) return;
  const lv=levels[Math.max(0,Math.min(planCurIdx,levels.length-1))];
  const floorY = lv.elev + planVerticalOffset();
  const cutY = floorY + planHeadroom;   // 바닥 표고 + 사용자 절단높이
  if(!secPlanPlane) secPlanPlane=new THREE.Plane();
  secPlanPlane.set(new THREE.Vector3(0,-1,0), cutY);   // y <= cutY 유지(위쪽 잘라냄)
  secClipPlanes=[secPlanPlane]; applySecClip(true);
  buildPlanGrid(floorY);
  if(reframe) planFrameTop(cutY);   // 절단높이 조절 시엔 카메라 고정(리프레임 안 함)
  setTxt("status",`평면도 — ${lv.name} (EL ${lv.elev}) · 절단 바닥+${planHeadroom.toFixed(1)}m · 드래그=이동 · 휠=줌`);
  dirty=true;
}
// 모델을 위에서 내려다보도록 카메라 프레이밍(짐벌 회피 위해 미세 기울기, up은 Y 유지 → orbit 정상)
function planFrameTop(cutY){
  const sb=secBoxOf(); if(!sb || !isFinite(sb.min.x)) return;
  const sc=sb.getCenter(new THREE.Vector3()); const sLen=sb.getSize(new THREE.Vector3()).length()||sizeLen;
  const tgt=new THREE.Vector3(sc.x, cutY, sc.z);
  const halfX=(sb.max.x-sb.min.x)/2, halfZ=(sb.max.z-sb.min.z)/2;
  const fov=THREE.MathUtils.degToRad(camera.fov||50);
  // TOP 뷰: 화면 가로=월드 X, 세로=월드 Z → 가로 성분만 aspect로 나눠야 좁은 화면에서 안 잘린다
  const asp=Math.max(camera.aspect||1, 1e-3);
  const dist=Math.max(halfX/asp, halfZ, sLen*0.1)/Math.tan(fov*0.5)*1.2;
  camera.up.set(0,1,0);
  const endPos=new THREE.Vector3(sc.x + dist*1e-3, cutY+dist, sc.z);
  zActive=false;
  camTween={ p0:camera.position.clone(), p1:endPos, t0:controls.target.clone(), t1:tgt, t:0, last:0 };
}
// 평면컷 대상 외 모델 숨김/복원
function hideOtherModels(keep){
  secHiddenModels=[];
  for(const md of allModels()){ if(md===keep) continue;
    md.object.visible=false; const s=edgeStates.get(md); if(s&&s.group) s.group.visible=false;
    secHiddenModels.push(md); }
  dirty=true;
}
function restoreHiddenModels(){
  for(const md of secHiddenModels){ md.object.visible=true; const s=edgeStates.get(md); if(s&&s.group) s.group.visible=(!xrayOn); }
  secHiddenModels=[]; dirty=true;
}
// 평면컷 대상 모델을 골라 나머지 숨기고 층 로드+컷
async function setPlanModel(md){
  restoreHiddenModels();
  secClipPlanes=[]; applySecClip(false);   // 이전 대상 클립 해제
  secModel=md; hideOtherModels(md); planLevelsCache=null;
  const levels=await loadPlanLevels();
  if(levels.length){ const midWY=secBoxOf().getCenter(new THREE.Vector3()).y; let best=0,bd=Infinity;
    levels.forEach((lv,i)=>{ const wy=lv.elev+planVerticalOffset(); const d=Math.abs(wy-midWY); if(d<bd){bd=d;best=i;} }); planCurIdx=best; }
  renderPlanLevels(levels);
  if(levels.length) applyPlanCut(); else setTxt("status","평면도 — 이 모델에 층 정보 없음");
  dirty=true;
}
function renderPlanModelSel(){
  const sel=$("planModelSel"); if(!sel) return;
  const mds=allModels(); const names=[modelName,...EXTRA_MODELS];
  if(mds.length<2){ sel.style.display="none"; return; }
  sel.style.display=""; sel.innerHTML="";
  mds.forEach((md,i)=>{ const o=document.createElement("option"); o.value=String(i); o.textContent=names[i]||("모델 "+(i+1)); if(md===secModel) o.selected=true; sel.appendChild(o); });
  sel.onchange=()=>{ const md=allModels()[+sel.value]; setPlanModel(md); };
}
async function planOn(){
  // 멀티: 선택한 모델(있으면) 아니면 첫 모델을 컷 대상으로, 나머지는 숨김
  secModel = (allModels().length>1 && selModel && selectedIds.length) ? selModel : model;
  hideOtherModels(secModel); planLevelsCache=null; renderPlanModelSel();
  const levels=await loadPlanLevels();
  // 기본 층: 대상 모델 중간 높이에 가장 가까운 층
  if(levels.length){ const midWY=secBoxOf().getCenter(new THREE.Vector3()).y; let best=0,bd=Infinity;
    levels.forEach((lv,i)=>{ const wy=lv.elev+planVerticalOffset(); const d=Math.abs(wy-midWY); if(d<bd){bd=d;best=i;} });
    planCurIdx=best;
  }
  renderPlanLevels(levels);
  // bimlyte식: 시점 회전 금지(팬/줌만), ViewCube 숨김
  controls.enableRotate=false;
  const vc=$("viewcube"); if(vc) vc.style.display="none";
  if(levels.length) applyPlanCut(); else setTxt("status","평면도 — 층 정보 없음");
}
function planOff(){
  secClipPlanes=[]; applySecClip(false);   // 대상 모델 클립 해제(secModel 아직 유효)
  restoreHiddenModels(); secModel=null; planLevelsCache=null;
  secPlanPlane=null;
  if(planGrid){ scene.remove(planGrid); planGrid.geometry.dispose(); planGrid.material.dispose(); planGrid=null; }
  controls.enableRotate=true;   // 회전 복구
  const vc=$("viewcube"); if(vc) vc.style.display="";
  const pu=$("planUI"); if(pu) pu.style.display="none";
  dirty=true;
}

// ── 단면 선택/전환 (측정 패널식 선택창) ───────────────────────────────────
async function activateSection(style){
  if(secStyle===style){ deactivateSection(); return; }   // 같은 방식 다시 → 해제
  deactivateSection();
  secStyle=style;
  if(style==="plan"){
    syncSecUI(); await planOn(); refreshCursor(); dirty=true; return;   // 평면도는 선택 AABB 불필요(층 기준)
  }
  const selBB = await selectionAABB();   // 선택 객체 있으면 그 AABB, 없으면 null(전체 모델)
  const scope = selBB ? `선택 객체(${selectedIds.length}개)` : "전체 모델";
  obbOn(selBB); setTxt("status",`단면 회전형 — ${scope} 기준 · 화살표 이동/링 회전/면 드래그 크기조절`);   // style==="plane"
  syncSecUI(); refreshCursor();
  dirty=true;
}
function deactivateSection(){
  if(secStyle==="plane") obbOff(); else if(secStyle==="plan") planOff();
  secStyle=null; secClipPlanes=[]; applySecClip(false); controls.enabled=true;
  syncSecUI(); refreshCursor(); dirty=true;
}
function syncSecUI(){
  $("btnSection").classList.toggle("on", secStyle!==null);
  const on=secStyle!==null; $("secPanel") && $("secPanel").classList.toggle("hidden", !secOpen);
  document.querySelectorAll('input[name="sstyle"]').forEach(r=>{ r.checked=(r.value===secStyle); r.closest(".mradio").classList.toggle("on", r.value===secStyle); });
  const off=$("secOff"); if(off) off.style.display = on? "block":"none";
  const pu=$("planUI"); if(pu) pu.style.display = (secStyle==="plan")? "block":"none";
}
let secOpen=false;
function openSecPanel(){ secOpen=true; $("secPanel").classList.remove("hidden"); $("btnSection").classList.add("on"); syncSecUI(); }
function closeSecPanel(){ secOpen=false; $("secPanel").classList.add("hidden"); if(secStyle===null) $("btnSection").classList.remove("on"); }
// 사용자가 패널을 닫을 때: 평면도 상태면 시점/회전잠금/그리드가 걸려있어 전체 초기화로 확실히 원복
function userCloseSecPanel(){ if(secStyle==="plan"){ doFullReset(); return; } closeSecPanel(); }
$("btnSection").onclick = ()=> secOpen ? userCloseSecPanel() : openSecPanel();
if($("secClose")) $("secClose").onclick = userCloseSecPanel;
if($("secOff")) $("secOff").onclick = ()=> deactivateSection();
document.querySelectorAll('input[name="sstyle"]').forEach(r=> r.addEventListener("change", ()=> activateSection(r.value)));
// 평면도 절단 높이 슬라이더
if($("planCutSlider")) $("planCutSlider").oninput=(e)=>{ planHeadroom=parseFloat(e.target.value); setTxt("planCutVal", planHeadroom.toFixed(1)+" m"); if(secStyle==="plan") applyPlanCut(false); };   // 절단높이만 변경(카메라 고정)
// 회전형 이동/회전 겹침은 Speckle 방식(드래그 시작 시 다른 기즈모 detach)으로 obbOn 내부에서 처리.

async function doFullReset(){ await clearSel(); isoActive=false; isoKeepIds=[]; isolatedNode=null; isoModel=null;
  for(const md of allModels()){ md.object.visible=true; try{ await md.setVisible(undefined,true); await md.resetColor(undefined);}catch{} const s=edgeStates.get(md); if(s&&s.group) s.group.visible=true; }
  deactivateSection(); closeSecPanel(); $("btnSection").classList.remove("on");
  closeMeasure(); clearAllMeasure(); resetTreeState();
  showAllEdges(); await setViewMode("normal");   // 투시/와이어 확실히 해제 + opacity 원복
  await upd(); fitAll(); setTxt("status","초기화됨"); }
$("btnReset").onclick = doFullReset;

// ── 컬링 On/Off 토글 ─────────────────────────────────────────────────────
// DEFAULT: frustum + 거리(화면크기) 컬링 + LOD 와이어 (기본, 성능 최적)
// ALL_VISIBLE: 컬링·LOD 전부 끔 → 보이는 모든 요소를 항상 풀 지오메트리로 렌더(성능 비교/최악 케이스)
let cullOff = false;
async function setCulling(off){
  if(!model){ return; }
  clearSelOverlay();   // LOD 모드 전환으로 타일 지오메트리 교체 가능 → 스테일 참조 방지, nudge 후 재빌드
  cullOff = off;
  const mode = off ? FRAGS.LodMode.ALL_VISIBLE : FRAGS.LodMode.DEFAULT;
  for(const md of allModels()){ try{ md.setLodMode(mode); }catch(e){ console.warn("setLodMode 실패", e); } }   // 멀티: 전 모델
  $("btnCull").classList.toggle("on", off);
  $("btnCull").setAttribute("data-tip", off ? "컬링 꺼짐 — 모든 지오메트리 표시 중(클릭시 켜기)" : "컬링 On/Off (끄면 모든 지오메트리 표시 — 성능 비교용)");
  nudge();   // 컬링 LOD 변경: 비블로킹 burst 반영
  setTxt("status", off ? "컬링 OFF — 전체 지오메트리 렌더" : "컬링 ON — 기본(frustum+LOD)");
}
$("btnCull").onclick = ()=> setCulling(!cullOff);

// ── ViewCube (bimcamel/xeokit식 내비게이션 큐브: 코너 큐브 면 클릭 → 표준 시점 이동) ──
// 표준 시점으로 카메라를 부드럽게 트윈 이동(방향 dir 기준, 현재 target/거리 유지)
let camTween=null;
function flyToView(dir){
  if(!center) return;
  // ViewCube는 "표준 시점"이므로 현재 줌/팬 상태와 무관하게 항상 동일한 결과로 이동한다.
  //  → 타깃=모델 중심, 거리=모델이 화면에 담기는 고정 거리(fov 기반)
  const tgt = center.clone();
  let radius=0;   // d를 정한 뒤 그 방향의 화면 투영 크기로 계산한다(아래)
  // Top/Bottom은 수직 시선이라 up=(0,1,0)과 평행해 짐벌 발생 → 미세 기울기로 극축 유지.
  // 기울기는 항상 고정 방위(+Z)로 준다 → 어느 각도에서 눌러도 최종 화면 회전이 늘 동일.
  const d=dir.clone().normalize();
  if(Math.abs(d.y)>0.999){ d.z += 1e-3; d.normalize(); }
  camera.up.set(0,1,0);              // up은 항상 월드 Y → orbit이 뒤집히지 않음
  radius = box ? fitDistForBox(box, d, 1.12) : fitDist(sizeLen*0.5, 1.15);
  const endPos = tgt.clone().addScaledVector(d, radius);
  zActive=false;                     // 줌 이징 중단(충돌 방지)
  // 시작/끝의 "완전한 카메라 자세(위치+화면 회전)"를 만들어 하나의 slerp로 보간한다.
  //  → 방향만 맞추는 보간은 끝에서 화면 회전을 몰아서 처리(팽이처럼 홱 돎). 자세 보간은 전 구간에 고르게 분산.
  // 최종 자세는 실제 도착 카메라와 동일하게 산출(임시 카메라에 lookAt) → 시작/끝의 기준계가 어긋나지 않음
  const tmp=new THREE.PerspectiveCamera();
  tmp.up.set(0,1,0); tmp.position.copy(endPos); tmp.lookAt(tgt); tmp.updateMatrixWorld();
  const q1=tmp.quaternion.clone();
  const q0=camera.quaternion.clone();
  if(q0.dot(q1)<0) q1.set(-q1.x,-q1.y,-q1.z,-q1.w);   // 최단 경로(부호 정렬)
  const r0=camera.position.distanceTo(controls.target)||radius;
  camTween={ p0:camera.position.clone(), p1:endPos, t0:controls.target.clone(), t1:tgt,
             q0, q1, r0, r1:radius, t:0, last:0 };
  dirty=true;
}
function updateCamTween(now){
  if(!camTween) return;
  // 진행량은 "경과 시간 기준"이되, 한 프레임에 너무 많이 건너뛰지 않도록 스텝을 제한한다.
  //  → 빠른 기기: 320ms에 부드럽게 완료 / 느린 기기: 프레임 수를 확보해 끊김을 줄임(총 시간은 다소 늘어남)
  const dt=Math.min(now-(camTween.last||now), 50); camTween.last=now;
  const step=dt/(camTween.dur||320);
  camTween.t=Math.min(1, camTween.t + Math.min(step, 0.10));   // 프레임당 최대 10% 진행(≈최소 10프레임 확보)
  // easeInOutCubic — quad보다 시작/끝이 더 부드러워 저프레임에서도 끊김이 덜 보인다
  const t=camTween.t, e = t<0.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2;
  controls.target.lerpVectors(camTween.t0,camTween.t1,e);
  if(camTween.q0){
    // 카메라 '자세(위치+화면 회전)'를 통째로 slerp → 회전이 전 구간에 고르게 분산(끝에서 홱 도는 현상 제거)
    const q=new THREE.Quaternion().slerpQuaternions(camTween.q0, camTween.q1, e);
    const r=camTween.r0+(camTween.r1-camTween.r0)*e;
    camera.position.copy(controls.target).add(new THREE.Vector3(0,0,1).applyQuaternion(q).multiplyScalar(r));
    camera.quaternion.copy(q);   // 화면 회전도 보간값 사용(lookAt으로 덮지 않음)
  } else {
    camera.position.lerpVectors(camTween.p0,camTween.p1,e);
    camera.lookAt(controls.target);
  }
  if(camTween.t>=1){   // 종료 시 목표에 정확히 스냅(항상 동일한 최종 뷰)
    camera.position.copy(camTween.p1); controls.target.copy(camTween.t1);
    if(camTween.q1) camera.quaternion.copy(camTween.q1);   // 자세도 보간 목표값 그대로(재계산 시 점프 발생)
    else { camera.up.set(0,1,0); camera.lookAt(controls.target); }
  }
  const r=camera.position.distanceTo(controls.target);
  camera.near=Math.max(r*0.02,0.01); camera.far=r+(sizeLen||100)*2.5; camera.updateProjectionMatrix();
  // 트윈 중에는 controls.update()가 카메라 자세를 되돌리므로 마지막 프레임에만 동기화
  if(camTween.t>=1){ controls.update(); }
  dirty=true;
  if(camTween.t>=1){ camTween=null; syncZoom(); dirty=true; lastFragUpd=0; }   // 종료 즉시 LOD 갱신 재개
}
// 코너 큐브: 6면 라벨 + hover 하이라이트 + 클릭 → flyToView
const FACES=[  // BoxGeometry 재질 순서: +X,-X,+Y,-Y,+Z,-Z
  { label:"RIGHT", dir:new THREE.Vector3( 1,0,0) },
  { label:"LEFT",  dir:new THREE.Vector3(-1,0,0) },
  { label:"TOP",   dir:new THREE.Vector3(0, 1,0) },
  { label:"BOTTOM",dir:new THREE.Vector3(0,-1,0) },
  { label:"FRONT", dir:new THREE.Vector3(0,0, 1) },
  { label:"BACK",  dir:new THREE.Vector3(0,0,-1) },
];
function faceIndexFromNormal(n){
  if(Math.abs(n.x)>0.5) return n.x>0?0:1;
  if(Math.abs(n.y)>0.5) return n.y>0?2:3;
  return n.z>0?4:5;
}
// 큐브 면 텍스처(테마별): 다크=어두운 슬레이트+밝은 글자 / 라이트=밝은 회색+진한 글자
function makeFaceTexture(label, light){
  const s=128, cv=document.createElement("canvas"); cv.width=cv.height=s; const g=cv.getContext("2d");
  g.fillStyle = light?"#eaeef6":"#232c37"; g.fillRect(0,0,s,s);
  g.strokeStyle = light?"#bcc7d7":"#3a4653"; g.lineWidth=6; g.strokeRect(3,3,s-6,s-6);
  g.fillStyle = light?"#22417c":"#cfe0ff"; g.font=(light?"700":"600")+" 20px Pretendard,system-ui,sans-serif"; g.textAlign="center"; g.textBaseline="middle";
  g.fillText(label, s/2, s/2);
  const tx=new THREE.CanvasTexture(cv); tx.anisotropy=4; return tx;
}
let cubeRenderer=null, cubeScene=null, cubeCam=null, cubeMesh=null, cubeMats=[], cubeRay=null, cubeHover=-1, cubeEdges=null, cubeLight=false;
const cubeEdgeHex=()=> cubeLight?0x9db2d6:0x5b8cff, cubeHoverHex=()=> cubeLight?0xa9c4ff:0x8fb0ff;
function initViewCube(){
  const host=$("viewcube"); if(!host) return;
  cubeLight = document.documentElement.getAttribute("data-theme")==="light";
  // 큐브 크기는 CSS 토큰(--cube)이 정한다 → 렌더 버퍼를 실제 표시 크기에 맞춘다.
  // updateStyle=false여야 인라인 스타일이 안 붙어 CSS의 width/height:100%가 유지된다.
  const S=Math.round(host.getBoundingClientRect().width)||104, DPR=Math.min(devicePixelRatio,2);
  cubeRenderer=new THREE.WebGLRenderer({ alpha:true, antialias:true });
  cubeRenderer.setPixelRatio(DPR); cubeRenderer.setSize(S,S,false); host.appendChild(cubeRenderer.domElement);
  cubeScene=new THREE.Scene();
  cubeCam=new THREE.PerspectiveCamera(36,1,0.1,50);
  cubeMats=FACES.map(f=> new THREE.MeshBasicMaterial({ map:makeFaceTexture(f.label, cubeLight) }));
  cubeMesh=new THREE.Mesh(new THREE.BoxGeometry(1.35,1.35,1.35), cubeMats);
  cubeScene.add(cubeMesh);
  cubeEdges=new THREE.LineSegments(new THREE.EdgesGeometry(cubeMesh.geometry), new THREE.LineBasicMaterial({ color:cubeEdgeHex() }));
  cubeMesh.add(cubeEdges);
  cubeRay=new THREE.Raycaster();
  const pick=(e)=>{ const r=cubeRenderer.domElement.getBoundingClientRect();
    cubeRay.setFromCamera(new THREE.Vector2(((e.clientX-r.left)/r.width)*2-1, -((e.clientY-r.top)/r.height)*2+1), cubeCam);
    const hit=cubeRay.intersectObject(cubeMesh,false)[0]; return hit? faceIndexFromNormal(hit.face.normal) : -1; };
  const setHover=(i)=>{ if(i===cubeHover) return;
    if(cubeHover>=0) cubeMats[cubeHover].color.setHex(0xffffff);
    cubeHover=i; if(i>=0) cubeMats[i].color.setHex(cubeHoverHex()); };
  cubeRenderer.domElement.addEventListener("pointermove", e=> setHover(pick(e)));
  cubeRenderer.domElement.addEventListener("pointerleave", ()=> setHover(-1));
  cubeRenderer.domElement.addEventListener("pointerdown", (e)=>{ e.stopPropagation();
    const i=pick(e); if(i>=0) flyToView(FACES[i].dir.clone()); });
}
// 화면 크기가 바뀌면 CSS 토큰(--cube)이 큐브 표시 크기를 바꾼다 → 렌더 버퍼도 맞춘다(스트레치 방지)
addEventListener("resize", ()=>{
  const host=$("viewcube"); if(!cubeRenderer || !host) return;
  const s=Math.round(host.getBoundingClientRect().width); if(!s) return;
  const cur=cubeRenderer.domElement.width / Math.min(devicePixelRatio,2);
  if(Math.abs(cur-s)>1){ cubeRenderer.setSize(s,s,false); dirty=true; }
});
// 테마 전환 시 큐브 면 텍스처·모서리 색 재생성
function rebuildCubeTheme(light){
  cubeLight=light; if(!cubeMats.length) return;
  cubeMats.forEach((m,i)=>{ if(m.map) m.map.dispose(); m.map=makeFaceTexture(FACES[i].label, light); m.color.setHex(0xffffff); m.needsUpdate=true; });
  if(cubeEdges) cubeEdges.material.color.setHex(cubeEdgeHex());
  cubeHover=-1; dirty=true;
}
const _cubeDir=new THREE.Vector3();
function updateViewCube(){
  if(!cubeRenderer) return;
  _cubeDir.subVectors(camera.position, controls.target); if(_cubeDir.lengthSq()<1e-9) _cubeDir.set(1,0.8,1); _cubeDir.normalize();
  cubeCam.position.copy(_cubeDir).multiplyScalar(3.4); cubeCam.up.copy(camera.up); cubeCam.lookAt(0,0,0);
  cubeRenderer.render(cubeScene, cubeCam);
}
initViewCube();
// 저장된 라이트 테마 적용(ViewCube 초기화 이후 안전하게)
try{ if(localStorage.getItem("bplusTheme")==="light") applyTheme("light"); }catch{}

// ── 측정 (Speckle measurements 재현: 직선/직각/면적/좌표 · 스냅·단위·정밀도) ──
let measType="", measUnit="m", measPrec=2, measSnap=true;
let measPending=[];                  // 진행 중 클릭 포인트(Vector3, fragments world)
const measurements=[];               // 완료 측정: {objs:[three obj], labels:[{el}]}
const measLabels=[];                 // 모든 라벨 {el,pos,render} — animate에서 화면 투영
const measGroup=new THREE.Group(); measGroup.renderOrder=3; scene.add(measGroup);
let pendingGroup=null;               // 진행 중(미완료) 임시 오버레이
let lastMClick=0;
const measLineMat=new THREE.LineBasicMaterial({ color:0x30c8ff, depthTest:false, transparent:true });
const measAxisMat=new THREE.LineDashedMaterial({ color:0xffa94d, depthTest:false, transparent:true });
const measAreaMat=new THREE.LineBasicMaterial({ color:0x4de0a0, depthTest:false, transparent:true });
const measDotGeo=new THREE.SphereGeometry(1,12,12);
const measDotMat=new THREE.MeshBasicMaterial({ color:0x30c8ff, depthTest:false, transparent:true });
const measDotMatA=new THREE.MeshBasicMaterial({ color:0x4de0a0, depthTest:false, transparent:true });
const UNIT={ m:1, cm:100, mm:1000 };
const fmtLen=(m)=> (m*UNIT[measUnit]).toFixed(measPrec)+" "+measUnit;
const fmtArea=(a)=> (a*UNIT[measUnit]*UNIT[measUnit]).toFixed(measPrec)+" "+measUnit+"²";
// 측정 점: 줌·모델크기와 무관하게 화면상 일정 픽셀 반경으로 유지(구 반경1 × 스케일)
const DOT_PX=5;   // 화면상 점 반경(px)
function dotScaleAt(pos){ const k=2*Math.tan(THREE.MathUtils.degToRad(camera.fov||50)*0.5)*(DOT_PX/Math.max(dom.clientHeight,1)); return Math.max(camera.position.distanceTo(pos)*k, 1e-4); }
function addDot(p, mat, parent){ const d=new THREE.Mesh(measDotGeo, mat); d.position.copy(p); d.scale.setScalar(dotScaleAt(p)); d.renderOrder=4; parent.add(d); return d; }
// 매 프레임 점 스케일 재계산(줌 변화 시에도 화면상 크기 일정)
function scaleMeasDots(){ if(!measGroup.children.length) return; measGroup.traverse(o=>{ if(o.isMesh) o.scale.setScalar(dotScaleAt(o.position)); }); }
function addLine(pts, mat, parent){ const l=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat); if(mat===measAxisMat) l.computeLineDistances(); l.renderOrder=3; parent.add(l); return l; }
function mkLabel(pos, cls, render){ const el=document.createElement("div"); el.className="mlbl"+(cls?" "+cls:""); el.textContent=render(); $("measLabels").appendChild(el); const L={el,pos:pos.clone(),render}; measLabels.push(L); return L; }
function relabelAll(){ for(const L of measLabels) if(L.render) L.el.textContent=L.render(); }

// 스냅: facePoints 정점 / snappedEdge 끝점 중 임계 내 최근접(자기검증 — 좌표계 달라도 거리로 필터)
function snapPoint(hit){
  const p=hit.point.clone(); if(!measSnap) return p;
  let best=p, bestD=Infinity; const thr2=(sizeLen*0.012)**2; const fp=hit.facePoints;
  if(fp&&fp.length) for(let i=0;i+2<fp.length;i+=3){ const dx=fp[i]-p.x,dy=fp[i+1]-p.y,dz=fp[i+2]-p.z; const d=dx*dx+dy*dy+dz*dz; if(d<bestD){bestD=d;best=new THREE.Vector3(fp[i],fp[i+1],fp[i+2]);} }
  if(hit.snappedEdgeP1){ const d=hit.snappedEdgeP1.distanceToSquared(p); if(d<bestD){bestD=d;best=hit.snappedEdgeP1.clone();} }
  if(hit.snappedEdgeP2){ const d=hit.snappedEdgeP2.distanceToSquared(p); if(d<bestD){bestD=d;best=hit.snappedEdgeP2.clone();} }
  return bestD<thr2 ? best : p;
}
// 라인 지오메트리만 해제(도트는 공유 measDotGeo라 유지) — 반복 측정 시 지오메트리 누수 방지
function disposeGroup(g){ if(!g) return; g.traverse(o=>{ if((o.isLine||o.isLineSegments) && o.geometry) o.geometry.dispose(); }); }
function resetPending(){ measPending=[]; if(pendingGroup){ measGroup.remove(pendingGroup); disposeGroup(pendingGroup); pendingGroup=null; } dirty=true; }
function refreshPending(){
  if(pendingGroup){ measGroup.remove(pendingGroup); disposeGroup(pendingGroup); pendingGroup=null; }
  pendingGroup=new THREE.Group(); measGroup.add(pendingGroup);
  const dm = measType==="area"?measDotMatA:measDotMat;
  for(const p of measPending) addDot(p, dm, pendingGroup);
  if(measPending.length>=2) addLine(measPending, measType==="area"?measAreaMat:measLineMat, pendingGroup);
  dirty=true;
}
// 좌표: fragments world → IFC 절대좌표 (edge 정렬로 검증된 순수 평행이동: ifc = world - center + origin)
function toIfc(p){ return modelOrigin ? p.clone().sub(center).add(new THREE.Vector3(modelOrigin[0],modelOrigin[1],modelOrigin[2])) : p.clone(); }

function finalizeCoord(p){
  const rec={objs:[],labels:[]}; rec.objs.push(addDot(p, measDotMat, measGroup));
  const ip=toIfc(p);
  rec.labels.push(mkLabel(p, null, ()=>`X ${ip.x.toFixed(measPrec)}  Y ${ip.y.toFixed(measPrec)}  Z ${ip.z.toFixed(measPrec)}`));
  measurements.push(rec); dirty=true;
}
function finalizeDist(){
  const [a,b]=measPending; const rec={objs:[],labels:[]};
  rec.objs.push(addDot(a,measDotMat,measGroup), addDot(b,measDotMat,measGroup), addLine([a,b],measLineMat,measGroup));
  rec.labels.push(mkLabel(a.clone().lerp(b,0.5), null, ()=>fmtLen(a.distanceTo(b))));
  measurements.push(rec); resetPending();
}
function finalizePerp(){
  const [a,b]=measPending; const rec={objs:[],labels:[],_pts:[a.clone(),b.clone()]};
  const c1=new THREE.Vector3(b.x,a.y,a.z), c2=new THREE.Vector3(b.x,a.y,b.z);  // ΔX → ΔZ(수평) → ΔY(수직, three Y-up)
  rec.objs.push(addDot(a,measDotMat,measGroup), addDot(b,measDotMat,measGroup));
  rec.objs.push(addLine([a,c1,c2,b], measAxisMat, measGroup), addLine([a,b], measLineMat, measGroup));
  const dx=Math.abs(b.x-a.x), dy=Math.abs(b.y-a.y), dz=Math.abs(b.z-a.z);
  if(dx>1e-6) rec.labels.push(mkLabel(a.clone().lerp(c1,0.5), "axis", ()=>"ΔX "+fmtLen(dx)));
  if(dz>1e-6) rec.labels.push(mkLabel(c1.clone().lerp(c2,0.5), "axis", ()=>"ΔZ "+fmtLen(dz)));
  if(dy>1e-6) rec.labels.push(mkLabel(c2.clone().lerp(b,0.5), "axis", ()=>"ΔY "+fmtLen(dy)));
  rec.labels.push(mkLabel(a.clone().lerp(b,0.5), null, ()=>fmtLen(a.distanceTo(b))));
  measurements.push(rec); resetPending();
}
function polygonArea(pts){ // Newell 3D 다각형 면적
  const n=new THREE.Vector3();
  for(let i=0;i<pts.length;i++){ const c=pts[i], nx=pts[(i+1)%pts.length];
    n.x+=(c.y-nx.y)*(c.z+nx.z); n.y+=(c.z-nx.z)*(c.x+nx.x); n.z+=(c.x-nx.x)*(c.y+nx.y); }
  return n.length()*0.5;
}
function finalizeArea(){
  if(measPending.length<3){ return; }
  const pts=measPending.slice(); const rec={objs:[],labels:[]};
  for(const p of pts) rec.objs.push(addDot(p, measDotMatA, measGroup));
  rec.objs.push(addLine([...pts, pts[0]], measAreaMat, measGroup));
  const centroid=new THREE.Vector3(); pts.forEach(p=>centroid.add(p)); centroid.multiplyScalar(1/pts.length);
  rec.labels.push(mkLabel(centroid, "area", ()=>fmtArea(polygonArea(pts))));
  measurements.push(rec); resetPending();
}
async function measureClick(clientX, clientY){
  const rect=dom.getBoundingClientRect(); const mouse=new THREE.Vector2(clientX-rect.left, clientY-rect.top);
  const r=await raycastAny({camera,mouse,dom}); let hit=r?r.h:null;   // 멀티: 전 모델 대상 측정
  if(!hit||!hit.point){ setTxt("status","측정: 빈 공간 — 모델 표면을 클릭"); return; }
  const p=snapPoint(hit);
  if(measType==="coord"){ finalizeCoord(p); updateHint(); return; }
  const now=performance.now();
  if(measType==="area" && measPending.length>=3 && now-lastMClick<350){ finalizeArea(); lastMClick=0; updateHint(); return; }  // 더블클릭 마감
  lastMClick=now;
  measPending.push(p); refreshPending();
  if(measType==="dist" && measPending.length===2) finalizeDist();
  else if(measType==="perp" && measPending.length===2) finalizePerp();
  updateHint();
}
function updateHint(){ const el=$("measHint"); if(!el) return; let t="";
  if(measType==="coord") t="한 점을 클릭하면 X·Y·Z 좌표가 표시됩니다.";
  else if(measType==="area") t = (measPending.length<3?`점 3개 이상 클릭 (현재 ${measPending.length}). `:`현재 ${measPending.length}점. `)+"더블클릭으로 면적 마감.";
  else t = measPending.length===0 ? "첫 점을 클릭하세요." : "두 번째 점을 클릭하세요.";
  el.textContent=t;
}
function clearAllMeasure(){
  for(const rec of measurements) for(const o of rec.objs){ measGroup.remove(o); if(o.geometry && o.geometry!==measDotGeo) o.geometry.dispose(); }
  measurements.length=0; resetPending();
  for(const L of measLabels) L.el.remove(); measLabels.length=0;
  dirty=true;
}
// 측정 라벨 화면 투영(매 프레임, 라벨 없으면 즉시 반환)
const _mv=new THREE.Vector3();
function updateMeasLabels(){
  if(!measLabels.length) return;
  const W=dom.clientWidth, H=dom.clientHeight;
  for(const L of measLabels){ _mv.copy(L.pos).project(camera);
    if(_mv.z>1 || _mv.z<-1){ L.el.style.display="none"; continue; }
    L.el.style.display="block";
    L.el.style.transform=`translate(-50%,-150%) translate(${(_mv.x*0.5+0.5)*W}px,${(-_mv.y*0.5+0.5)*H}px)`;
  }
}
// 측정 패널 제어
function selectMeasType(t){ measType=t; resetPending();
  document.querySelectorAll('input[name="mtype"]').forEach(r=>{ r.checked=(r.value===t); r.closest(".mradio").classList.toggle("on", r.value===t); });
  updateHint();
}
function openMeasure(){ if(!measType) selectMeasType("dist"); $("measPanel").classList.remove("hidden"); $("btnMeasure").classList.add("on"); setTxt("status","측정 모드"); refreshCursor(); }
function closeMeasure(){ measType=""; resetPending(); $("measPanel").classList.add("hidden"); $("btnMeasure").classList.remove("on"); setTxt("status","READY"); refreshCursor(); }
$("btnMeasure").onclick=()=> measType ? closeMeasure() : openMeasure();
$("measClose").onclick=()=> closeMeasure();
document.querySelectorAll('input[name="mtype"]').forEach(r=> r.addEventListener("change", ()=>{ if(r.checked) selectMeasType(r.value); }));
$("measUnit").onchange=(e)=>{ measUnit=e.target.value; relabelAll(); };
$("measPrec").onchange=(e)=>{ measPrec=parseInt(e.target.value,10); relabelAll(); };
$("measSnap").onchange=(e)=>{ measSnap=e.target.checked; };
$("measClear").onclick=()=> clearAllMeasure();
window.addEventListener("keydown", (e)=>{ if(e.key==="Escape" && measType){ if(measPending.length) resetPending(); else closeMeasure(); } });

// 흰색화는 매 프레임 전체 traverse가 아니라 조작 후 짧은 창(800ms) 동안 throttle(≤8회/초)로만 실행 → 조작 성능 회복
let lastWhiten = 0, lastTris = 0, whitenUntil = 0, lastFragUpd = 0;
function animate(){
  stats.begin();
  const now = performance.now();
  updateCamTween(now);   // ViewCube 표준 시점 트윈
  updateZoom(now);   // Speckle식 줌 이징(Damper) — 회전/팬 드래그 중이 아닐 때만
  // fragments.update()(7.9만 객체 컬링/LOD)는 매 프레임이 아니라 ~90ms마다만 → 조작 CPU 비용 대폭 절감.
  // 렌더는 매 프레임이라 카메라는 부드럽고, 지오메트리 LOD만 최대 90ms 지연.
  // 시점 트윈(ViewCube) 중에는 무거운 LOD/화이트닝을 미뤄 프레임을 확보 → 회전이 부드럽게 보임
  const tweening = camTween!==null;
  if(!tweening && (dirty || now < updateBurstUntil) && now - lastFragUpd > 90){ fragments.update(); if(now>=updateBurstUntil) dirty=false; lastFragUpd = now; whitenUntil = now+800;
    if(xrayOn) applySurfaceOpacity();   // LOD 재질 교체 후에도 투시 유지(60메시 traverse — 가벼움)
    if(selById.size) selResyncAt = now + 260;   // 스트리밍으로 새 타일 유입 → 정착 후 선택 오버레이 재빌드 예약
  }
  // 카메라 정착 시 오버레이 재동기화(타일 지오메트리는 폐기 안 되므로 지연돼도 크래시 없음)
  if(selResyncAt && now >= selResyncAt && now - lastFragUpd > 90){ selResyncAt = 0; rebuildSelOverlay(); }
  if(secStyle) applySecClip(true);   // LOD로 늘어나는 재질까지 매 프레임 클리핑 보장(count 변화 시에만 recompile)
  if(!tweening) controls.update();   // 트윈 중엔 카메라 자세를 직접 제어(controls가 덮어쓰지 않도록)
  if(!tweening && edgeGroup && now < whitenUntil && now - lastWhiten > 120){ whitenAndOffset(); lastWhiten = now; }  // LOD가 색 되돌린 것만 보정
  scaleMeasDots();                 // 측정 점: 화면상 일정 크기 유지(렌더 직전)
  renderer.render(scene,camera);   // 직접 렌더 (화이트 표면 + 검정 엣지선)
  updateViewCube();                // 코너 내비게이션 큐브 렌더(카메라 방향 반영)
  updateMeasLabels();              // 측정 라벨 화면 투영(라벨 없으면 즉시 반환)
  if(zoomCursorUntil && now<zoomCursorUntil && !cursorLock){ const z=dom.style.cursor; if(z!=="zoom-in"&&z!=="zoom-out") setCursor(lastZoomCur); }   // 외부 요인이 되돌려도 줌 커서 유지
  if(now - lastTris > 400){ const t=renderer.info.render.triangles.toLocaleString(); setTxt("tris", t); setTxt("tris2", t); lastTris = now;
    const fb=$("btnFilterReset"); if(fb) fb.classList.toggle("show", filtersActive());   // 필터 활성 시에만 노출
  }
  stats.end(); requestAnimationFrame(animate);
}
animate();
if(DEBUG) window.__b = { get model(){return model;}, camera, controls, get box(){return box;}, scene, renderer };
main().catch(e=>{ errorLoading(e.message); setTxt("status","ERROR: "+e.message); console.error(e); });
