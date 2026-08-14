// IFC → 요소별 엣지 + 기존 .frag → 단일 .fragx (매직 FRGX)
// 포맷: [4B magic][u32 ver][3×f64 origin][u32 fragLen][u32 edgeLen][frag bytes][edge f32 (origin 상대)]
import WebIFC from "web-ifc";
import * as THREE from "three";
import fs from "fs";
import zlib from "zlib";
const name = process.argv[2] || "용담본댐";
const SMOOTH = parseFloat(process.argv[3] || "30");   // 법선/면 각도 허용(°): 이보다 크게 벌어지면 hard edge
const THIN = parseFloat(process.argv[5] || "0.9");    // 두 축이 이보다 작은 얇은 봉/파이프는 엣지 생략(xeokit식 깔끔)
const ifcPath = `../../model/${name}.ifc`;
const fragPath = `../../converted/fragments/${name}.frag`;
const outPath = `web/data/${name}.fragx`;

// ── 스무딩 인식 엣지 추출 (CAD 표준 / xeokit식 매끈함) ──────────────────────────
// 면 각도(dihedral)만 보면 매끈하게 셰이딩된 원기둥(파이프·파일)의 패싯까지 다 그려 난잡해짐.
// 대신 exporter가 준 "정점 법선"을 사용: 인접 두 면이 공유 정점에서 같은 법선을 쓰면(연속=매끈) 스킵,
// 법선이 분리(불연속)돼 있으면(진짜 모서리) 그린다. + boundary(1면) 엣지는 항상 그림.
// positions/normals: 로컬 정점 배열(정점당 3), indices: 삼각형 인덱스.
// 반환: 로컬 좌표 세그먼트 위치 배열 [x,y,z, x,y,z, ...]
function buildEdges(positions, normals, indices, smoothDeg){
  const precision = 1e4;
  const posMap = new Map();
  const uniq = [];                                   // welded 고유 정점(위치)
  const vId = new Int32Array(positions.length/3);    // 원본정점 → 위치 고유id
  let un = 0;
  for(let i=0;i<positions.length;i+=3){
    const x=positions[i],y=positions[i+1],z=positions[i+2];
    const key=Math.round(x*precision)+'_'+Math.round(y*precision)+'_'+Math.round(z*precision);
    let id=posMap.get(key);
    if(id===undefined){ id=un++; posMap.set(key,id); uniq.push(x,y,z); }
    vId[i/3]=id;
  }
  const nI = indices.length, nTri = (nI/3)|0;
  const smoothDot = Math.cos(Math.PI/180*smoothDeg);
  const nd = (a,b)=> normals[a*3]*normals[b*3]+normals[a*3+1]*normals[b*3+1]+normals[a*3+2]*normals[b*3+2];
  // 위치쌍(무방향) 키로 엣지 수집. 각 엣지의 두 끝점에서 "원본 정점 인덱스"를 저장해 법선 비교.
  const edges = new Map();
  for(let f=0;f<nTri;f++){
    for(let j=0;j<3;j++){
      const oa=indices[f*3+j], ob=indices[f*3+((j+1)%3)];   // 원본 정점 인덱스
      const wa=vId[oa], wb=vId[ob];
      let i1,i2,vMin,vMax;
      if(wa<wb){ i1=wa;i2=wb;vMin=oa;vMax=ob; } else { i1=wb;i2=wa;vMin=ob;vMax=oa; }
      const key=i1+'_'+i2;
      const e=edges.get(key);
      if(e===undefined){ edges.set(key,{i1,i2,vMin,vMax,count:1,hard:false}); }
      else { e.count++;
        // 두 면이 이 엣지에서 같은(연속) 법선을 쓰는지: 다르면 hard
        if(nd(e.vMin,vMin) < smoothDot || nd(e.vMax,vMax) < smoothDot) e.hard = true;
      }
    }
  }
  const out=[];
  for(const e of edges.values()){
    if(e.count===1 || e.hard){                       // boundary(1면) 또는 법선 불연속(모서리)만 그림
      out.push(uniq[e.i1*3],uniq[e.i1*3+1],uniq[e.i1*3+2], uniq[e.i2*3],uniq[e.i2*3+1],uniq[e.i2*3+2]);
    }
  }
  return out;
}

// readFileSync는 2GiB를 넘기지 못한다(ERR_FS_FILE_TOO_LARGE) → 2GB급 IFC는 청크로 직접 읽는다.
function readWholeFile(p){
  const size = fs.statSync(p).size;
  if(size <= 2**31-1) return new Uint8Array(fs.readFileSync(p));
  const buf = Buffer.allocUnsafe(size);
  const fd = fs.openSync(p, "r");
  try{
    const CHUNK = 1<<30; let off = 0;
    while(off < size){
      const n = fs.readSync(fd, buf, off, Math.min(CHUNK, size-off), off);
      if(n <= 0) break;
      off += n;
    }
    if(off !== size) throw new Error(`읽기 불완전: ${off}/${size}`);
  } finally { fs.closeSync(fd); }
  return new Uint8Array(buf.buffer, buf.byteOffset, size);
}

const CSEG = parseInt(process.argv[4] || "12");   // 원형 테셀레이션(곡면 패싯 각도↓ → 파이프 매끈)
// NO_EDGES=1: 엣지 추출을 건너뛰고 .frag만 감싼 .fragx를 만든다.
// web-ifc는 wasm32라 주소공간이 4GB로 묶여 있어, 2GB급 IFC의 전체 지오메트리 스트리밍 중
// Aborted()로 죽는다. 외곽선만 포기하면 뷰어는 정상 동작하므로 대용량 대비 탈출구로 둔다.
const NO_EDGES = process.env.NO_EDGES === "1";
const api = NO_EDGES ? null : new WebIFC.IfcAPI();
if(api) await api.Init();
const mid = api ? api.OpenModel(readWholeFile(ifcPath), { CIRCLE_SEGMENTS: CSEG }) : -1;
const m = new THREE.Matrix4();
let posArr = []; // world 좌표 임시
let colArr = []; // 엣지 정점별 색(Uint8 RGB) = xeokit식 "원본 표면색×0.5"
let ranges = []; // 요소별 엣지 범위 [expressID, vertStart, vertCount, ...] (요소별 숨기기용)
function edgeColorOf(pc){
  const r=pc?pc.x:0.78, g=pc?pc.y:0.78, b=pc?pc.z:0.78;   // 원본 IFC 재질색
  return [ Math.round(r*0.5*255), Math.round(g*0.5*255), Math.round(b*0.5*255) ];  // ×0.5 (xeokit color.rgb*0.5)
}
// 전체 geometry world bbox (엣지 유무와 무관) → fragments 모델 중심과 일치시켜 정렬 (떠보임 버그 방지)
let fmnx=1e30,fmny=1e30,fmnz=1e30,fmxx=-1e30,fmxy=-1e30,fmxz=-1e30;
const _c=new THREE.Vector3();
const t0=Date.now();
if(api) api.StreamAllMeshes(mid, (mesh)=>{
  const geoms = mesh.geometries;
  const ms0 = posArr.length/3;   // 이 요소 엣지 정점 시작
  for(let i=0;i<geoms.size();i++){
    const pg = geoms.get(i);
    try{
      const g = api.GetGeometry(mid, pg.geometryExpressID);
      const va = api.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize());
      const ia = api.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize());
      const nV = va.length/6; const pos=new Float32Array(nV*3); const nor=new Float32Array(nV*3);
      let lmnx=1e30,lmny=1e30,lmnz=1e30,lmxx=-1e30,lmxy=-1e30,lmxz=-1e30;
      for(let v=0;v<nV;v++){ const x=va[v*6],y=va[v*6+1],z=va[v*6+2]; pos[v*3]=x;pos[v*3+1]=y;pos[v*3+2]=z;
        nor[v*3]=va[v*6+3]; nor[v*3+1]=va[v*6+4]; nor[v*3+2]=va[v*6+5];   // web-ifc 정점 법선(스무딩 판정용)
        if(x<lmnx)lmnx=x; if(x>lmxx)lmxx=x; if(y<lmny)lmny=y; if(y>lmxy)lmxy=y; if(z<lmnz)lmnz=z; if(z>lmxz)lmxz=z; }
      m.fromArray(pg.flatTransformation);
      if(nV>0){
        const segs = buildEdges(pos, nor, ia, SMOOTH);
        const [er,eg,eb] = edgeColorOf(pg.color);   // 이 요소의 엣지 색(표면색×0.5)
        const vec=new THREE.Vector3();
        for(let k=0;k<segs.length;k+=3){ vec.set(segs[k],segs[k+1],segs[k+2]).applyMatrix4(m); posArr.push(vec.x,vec.y,vec.z); colArr.push(er,eg,eb); }
      }
      // 로컬 bbox 8코너를 world 변환해 전체 bbox 누적 (빈 geometry는 제외 → sentinel 오염 방지)
      if(nV>0 && lmxx>=lmnx)
      for(let cx=0;cx<2;cx++)for(let cy=0;cy<2;cy++)for(let cz=0;cz<2;cz++){
        _c.set(cx?lmxx:lmnx, cy?lmxy:lmny, cz?lmxz:lmnz).applyMatrix4(m);
        if(_c.x<fmnx)fmnx=_c.x; if(_c.x>fmxx)fmxx=_c.x; if(_c.y<fmny)fmny=_c.y; if(_c.y>fmxy)fmxy=_c.y; if(_c.z<fmnz)fmnz=_c.z; if(_c.z>fmxz)fmxz=_c.z; }
      g.delete();
    }catch(e){}
  }
  const mc = posArr.length/3 - ms0;   // 이 요소 엣지 정점 수
  if(mc>0) ranges.push(mesh.expressID, ms0, mc);   // [expressID(=localId), 정점시작, 정점수]
}, 0, 0);
if(api) api.CloseModel(mid);
console.log("엣지 세그먼트:", (posArr.length/6)|0, " / 추출", ((Date.now()-t0)/1000).toFixed(1),"s",);

// origin = 전체 geometry bbox 중심 (fragments 모델 중심과 일치 → 정렬 정확)
const ox=(fmnx+fmxx)/2, oy=(fmny+fmxy)/2, oz=(fmnz+fmxz)/2;
// ── 엣지 좌표 Uint16 양자화 (전송량 절반 + gzip 친화 + 파싱 고속) ──
const vertN = posArr.length/3;
// origin 상대 좌표의 축별 min/max
let qmnx=1e30,qmny=1e30,qmnz=1e30,qmxx=-1e30,qmxy=-1e30,qmxz=-1e30;
for(let i=0;i<posArr.length;i+=3){ const x=posArr[i]-ox,y=posArr[i+1]-oy,z=posArr[i+2]-oz;
  if(x<qmnx)qmnx=x;if(x>qmxx)qmxx=x;if(y<qmny)qmny=y;if(y>qmxy)qmxy=y;if(z<qmnz)qmnz=z;if(z>qmxz)qmxz=z; }
if(vertN===0){ qmnx=qmny=qmnz=0; qmxx=qmxy=qmxz=1; }
const qsx=(qmxx-qmnx)/65535||1, qsy=(qmxy-qmny)/65535||1, qsz=(qmxz-qmnz)/65535||1;  // 축별 스케일(≈8mm 정밀도)
const equ=new Uint16Array(posArr.length);
for(let i=0;i<posArr.length;i+=3){
  equ[i]  =Math.round(((posArr[i]  -ox)-qmnx)/qsx);
  equ[i+1]=Math.round(((posArr[i+1]-oy)-qmny)/qsy);
  equ[i+2]=Math.round(((posArr[i+2]-oz)-qmnz)/qsz);
}
const ecol=Uint8Array.from(colArr);   // 엣지 정점별 색
const rng=Uint32Array.from(ranges);   // 요소별 엣지 범위 [expressID,start,count,...]
const rangeCount = ranges.length/3;

let frag = fs.readFileSync(fragPath);
try{ if(frag.length>=2 && frag[0]===0x78) frag=zlib.inflateSync(frag); }catch{}   // ver5: frag raw 저장(로드 시 raw:true → 워커 pako.inflate 생략)
// 헤더(64B): magic[4] ver[4] origin f64×3[24] fragLen[4] vertN[4] qmin f32×3[12] qscale f32×3[12]
const header = Buffer.alloc(64);
header.write("FRGX",0,"ascii"); header.writeUInt32LE(5,4);   // ver 5 = ver4 + frag를 raw로 저장
header.writeDoubleLE(ox,8); header.writeDoubleLE(oy,16); header.writeDoubleLE(oz,24);
header.writeUInt32LE(frag.length,32); header.writeUInt32LE(vertN,36);
header.writeFloatLE(qmnx,40); header.writeFloatLE(qmny,44); header.writeFloatLE(qmnz,48);
header.writeFloatLE(qsx,52);  header.writeFloatLE(qsy,56);  header.writeFloatLE(qsz,60);
// ver4: [frag][edge u16 positions][edge u8 colors][u32 rangeCount][ranges u32×3]
const rcBuf=Buffer.alloc(4); rcBuf.writeUInt32LE(rangeCount,0);
const out = Buffer.concat([header, frag, Buffer.from(equ.buffer), Buffer.from(ecol.buffer), rcBuf, Buffer.from(rng.buffer)]);
fs.writeFileSync(outPath, out);
console.log("저장:", outPath, (out.length/1048576).toFixed(1)+"MB", " 정점:", vertN, " 요소범위:", rangeCount, " origin:", [ox|0,oy|0,oz|0]);
