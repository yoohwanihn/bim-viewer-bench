// IFC → 외곽선 → .fragx (ver4)  [메모리 안전 web-ifc 배치판]
// build-fragx.js와 동일한 정점법선 알고리즘·좌표계(web-ifc)지만:
//   - StreamAllMeshes(전부) 대신 카테고리별 StreamMeshes → 배치 사이 WASM 해제 (4GB 밑 유지, IfcImporter 방식)
//   - 엣지를 JS 배열에 쌓지 않고 임시 파일에 증분 기록 → Node 힙 폭증 방지
//   - wasm32(4GB 상한)라 물리적으로 호스트 메모리를 못 터뜨림 (ifcopenshell 17~38GB와 대조)
import WebIFC from "web-ifc";
import * as THREE from "three";
import fs from "fs";
import path from "path";
import zlib from "zlib";

const IFC   = process.argv[2];
const FRAG  = process.argv[3];
const OUT   = process.argv[4];
const SMOOTH = parseFloat(process.argv[5] || "30");
const CSEG   = parseInt(process.argv[6] || "12");
const TMPDIR = process.env.TMPDIR_EDGES || "/home/inhwan";
const tmpPos = path.join(TMPDIR, "edge_pos.f32");
const tmpCol = path.join(TMPDIR, "edge_col.u8");

// readFileSync 2GiB 한계 우회
function readWholeFile(p){
  const size = fs.statSync(p).size;
  if(size <= 2**31-1) return new Uint8Array(fs.readFileSync(p));
  const buf = Buffer.allocUnsafe(size); const fd = fs.openSync(p,"r");
  try{ const CH=1<<30; let off=0; while(off<size){ const n=fs.readSync(fd,buf,off,Math.min(CH,size-off),off); if(n<=0)break; off+=n; } }
  finally{ fs.closeSync(fd); }
  return new Uint8Array(buf.buffer, buf.byteOffset, size);
}

// ── build-fragx.js buildEdges 그대로 (정점법선 연속성 기반 feature edge) ──
function buildEdges(positions, normals, indices, smoothDeg){
  const precision = 1e4;
  const posMap = new Map(); const uniq = []; const vId = new Int32Array(positions.length/3); let un=0;
  for(let i=0;i<positions.length;i+=3){
    const x=positions[i],y=positions[i+1],z=positions[i+2];
    const key=Math.round(x*precision)+'_'+Math.round(y*precision)+'_'+Math.round(z*precision);
    let id=posMap.get(key); if(id===undefined){ id=un++; posMap.set(key,id); uniq.push(x,y,z); } vId[i/3]=id;
  }
  const nTri=(indices.length/3)|0; const smoothDot=Math.cos(Math.PI/180*smoothDeg);
  const nd=(a,b)=> normals[a*3]*normals[b*3]+normals[a*3+1]*normals[b*3+1]+normals[a*3+2]*normals[b*3+2];
  const edges=new Map();
  for(let f=0;f<nTri;f++) for(let j=0;j<3;j++){
    const oa=indices[f*3+j], ob=indices[f*3+((j+1)%3)]; const wa=vId[oa], wb=vId[ob];
    let i1,i2,vMin,vMax; if(wa<wb){i1=wa;i2=wb;vMin=oa;vMax=ob;}else{i1=wb;i2=wa;vMin=ob;vMax=oa;}
    const key=i1+'_'+i2; const e=edges.get(key);
    if(e===undefined){ edges.set(key,{i1,i2,vMin,vMax,count:1,hard:false}); }
    else{ e.count++; if(nd(e.vMin,vMin)<smoothDot||nd(e.vMax,vMax)<smoothDot) e.hard=true; }
  }
  const out=[];
  for(const e of edges.values()) if(e.count===1||e.hard)
    out.push(uniq[e.i1*3],uniq[e.i1*3+1],uniq[e.i1*3+2], uniq[e.i2*3],uniq[e.i2*3+1],uniq[e.i2*3+2]);
  return out;
}
function edgeColorOf(pc){ const r=pc?pc.x:0.78,g=pc?pc.y:0.78,b=pc?pc.z:0.78;
  return [Math.round(r*0.5*255),Math.round(g*0.5*255),Math.round(b*0.5*255)]; }

const t0=Date.now();
const api=new WebIFC.IfcAPI();
api.SetWasmPath(path.resolve("node_modules/web-ifc/")+"/", true);
await api.Init();
// COORDINATE_TO_ORIGIN은 쓰지 않는다: 멀티프로젝트 병합 파일에서 web-ifc가 "첫 프로젝트" 기준으로
//  전체를 옮겨 다른 공종이 어긋난다(fragments의 재중심과 불일치). 대신 아래에서 요소별 배치를
//  double로 정밀 계산하고, 임시 저장 시 "기준점(ref) 상대"로 두어 float32 정밀도를 유지한다.
const mid=api.OpenModel(readWholeFile(IFC), { CIRCLE_SEGMENTS: CSEG });
process.stderr.write(`opened ${((Date.now()-t0)/1000).toFixed(1)}s\n`);

const fdPos=fs.openSync(tmpPos,"w"), fdCol=fs.openSync(tmpCol,"w");
const m=new THREE.Matrix4(), vec=new THREE.Vector3(), _c=new THREE.Vector3();
let fmnx=1e30,fmny=1e30,fmnz=1e30,fmxx=-1e30,fmxy=-1e30,fmxz=-1e30;
// 첫 엣지 정점의 world좌표를 기준점(ref)으로 잡아, 임시파일엔 (vec-ref)만 float32로 저장한다.
//  큰 절대좌표(288M)를 그대로 float32로 쓰면 뭉개지지만, ref 상대값은 모델 규모(수백m)라 정밀 유지.
let refX=null, refY=0, refZ=0;
let vertTotal=0; const ranges=[];
// 재사용 버퍼(요소당 flush → JS 힙 억제)
let posBuf=Buffer.allocUnsafe(1<<20), colBuf=Buffer.allocUnsafe(1<<18);

const callback=(mesh)=>{
  const geoms=mesh.geometries; const startV=vertTotal;
  let pf=0, cf=0;   // 이 mesh의 버퍼 오프셋
  for(let i=0;i<geoms.size();i++){
    const pg=geoms.get(i);
    try{
      const g=api.GetGeometry(mid,pg.geometryExpressID);
      const va=api.GetVertexArray(g.GetVertexData(),g.GetVertexDataSize());
      const ia=api.GetIndexArray(g.GetIndexData(),g.GetIndexDataSize());
      const nV=va.length/6;
      if(nV>0){
        const pos=new Float32Array(nV*3), nor=new Float32Array(nV*3);
        let lmnx=1e30,lmny=1e30,lmnz=1e30,lmxx=-1e30,lmxy=-1e30,lmxz=-1e30;
        for(let v=0;v<nV;v++){ const x=va[v*6],y=va[v*6+1],z=va[v*6+2];
          pos[v*3]=x;pos[v*3+1]=y;pos[v*3+2]=z; nor[v*3]=va[v*6+3];nor[v*3+1]=va[v*6+4];nor[v*3+2]=va[v*6+5];
          if(x<lmnx)lmnx=x;if(x>lmxx)lmxx=x;if(y<lmny)lmny=y;if(y>lmxy)lmxy=y;if(z<lmnz)lmnz=z;if(z>lmxz)lmxz=z; }
        m.fromArray(pg.flatTransformation);
        // ★ 전체 지오메트리 bbox 누적(엣지 유무와 무관, 8코너 world 변환) → origin=fragments 모델 중심과 일치.
        //    (엣지 정점 bbox로만 잡으면 곡면 등 엣지 적은 부분 때문에 중심이 어긋나 외곽선이 offset됨)
        if(lmxx>=lmnx)
        for(let cx=0;cx<2;cx++)for(let cy=0;cy<2;cy++)for(let cz=0;cz<2;cz++){
          _c.set(cx?lmxx:lmnx, cy?lmxy:lmny, cz?lmxz:lmnz).applyMatrix4(m);
          if(_c.x<fmnx)fmnx=_c.x;if(_c.x>fmxx)fmxx=_c.x;if(_c.y<fmny)fmny=_c.y;if(_c.y>fmxy)fmxy=_c.y;if(_c.z<fmnz)fmnz=_c.z;if(_c.z>fmxz)fmxz=_c.z;
        }
        const segs=buildEdges(pos,nor,ia,SMOOTH); const [er,eg,eb]=edgeColorOf(pg.color);
        const need=segs.length/3;
        if(pf+need*12 > posBuf.length) posBuf=Buffer.concat([posBuf.subarray(0,pf), Buffer.allocUnsafe(Math.max(need*12, posBuf.length))]);
        if(cf+need*3 > colBuf.length) colBuf=Buffer.concat([colBuf.subarray(0,cf), Buffer.allocUnsafe(Math.max(need*3, colBuf.length))]);
        for(let k=0;k<segs.length;k+=3){ vec.set(segs[k],segs[k+1],segs[k+2]).applyMatrix4(m);
          if(refX===null){ refX=vec.x; refY=vec.y; refZ=vec.z; }   // 첫 정점 = 기준점
          posBuf.writeFloatLE(vec.x-refX,pf); posBuf.writeFloatLE(vec.y-refY,pf+4); posBuf.writeFloatLE(vec.z-refZ,pf+8); pf+=12;
          colBuf[cf]=er;colBuf[cf+1]=eg;colBuf[cf+2]=eb; cf+=3;
        }
        vertTotal += need;
      }
      g.delete();
    }catch(e){}
  }
  if(pf>0){ fs.writeSync(fdPos,posBuf,0,pf); fs.writeSync(fdCol,colBuf,0,cf); }
  const cnt=vertTotal-startV; if(cnt>0) ranges.push(mesh.expressID,startV,cnt);
};

// ── StreamAllMeshes (build-fragx와 동일 = product 단위, 정확) + 엣지는 파일 증분 기록으로 메모리 안전 ──
let done=0;
const cbWrap=(mesh)=>{ callback(mesh); if(++done%20000===0) process.stderr.write(`  ...${done} elems, ${vertTotal} edge-verts, ${((Date.now()-t0)/1000).toFixed(0)}s\n`); };
api.StreamAllMeshes(mid, cbWrap, 0, 0);
api.CloseModel(mid);
fs.closeSync(fdPos); fs.closeSync(fdCol);
process.stderr.write(`파싱완료 ${vertTotal} edge-verts, ${((Date.now()-t0)/1000).toFixed(1)}s\n`);

// ── 2패스: 임시파일에서 origin 상대 Uint16 양자화 → .fragx ──
const ox=(fmnx+fmxx)/2, oy=(fmny+fmxy)/2, oz=(fmnz+fmxz)/2;
const vertN=vertTotal;
// origin 상대 bbox
let qmnx=1e30,qmny=1e30,qmnz=1e30,qmxx=-1e30,qmxy=-1e30,qmxz=-1e30;
{ const rd=fs.openSync(tmpPos,"r"); const CH=1<<20; const b=Buffer.allocUnsafe(CH); let rem=vertN*12;
  while(rem>0){ const nb=fs.readSync(rd,b,0,Math.min(CH-CH%12,rem),null); if(nb<=0)break;
    for(let o=0;o+12<=nb;o+=12){ const x=(b.readFloatLE(o)+refX)-ox,y=(b.readFloatLE(o+4)+refY)-oy,z=(b.readFloatLE(o+8)+refZ)-oz;
      if(x<qmnx)qmnx=x;if(x>qmxx)qmxx=x;if(y<qmny)qmny=y;if(y>qmxy)qmxy=y;if(z<qmnz)qmnz=z;if(z>qmxz)qmxz=z; } rem-=nb; }
  fs.closeSync(rd); }
if(vertN===0){ qmnx=qmny=qmnz=0; qmxx=qmxy=qmxz=1; }
const qsx=(qmxx-qmnx)/65535||1, qsy=(qmxy-qmny)/65535||1, qsz=(qmxz-qmnz)/65535||1;

// ver5: frag를 raw(압축해제)로 저장 → 로드 시 fragments.load({raw:true})로 워커 pako.inflate 생략.
//   (전송압축은 서버 brotli가 담당하며, raw를 직접 brotli하면 이미-deflate된 것보다 압축률↑ → 전송량도 감소)
let frag=readWholeFile(FRAG);
try{ if(frag.length>=2 && frag[0]===0x78) frag=zlib.inflateSync(frag); }catch{}   // zlib(0x78) 헤더면 인플레이트, 이미 raw면 그대로
const header=Buffer.alloc(64); header.write("FRGX",0,"ascii"); header.writeUInt32LE(5,4);
header.writeDoubleLE(ox,8);header.writeDoubleLE(oy,16);header.writeDoubleLE(oz,24);
header.writeUInt32LE(frag.length,32);header.writeUInt32LE(vertN,36);
header.writeFloatLE(qmnx,40);header.writeFloatLE(qmny,44);header.writeFloatLE(qmnz,48);
header.writeFloatLE(qsx,52);header.writeFloatLE(qsy,56);header.writeFloatLE(qsz,60);
const rngBuf=Buffer.from(Uint32Array.from(ranges).buffer);
const rcBuf=Buffer.alloc(4); rcBuf.writeUInt32LE(ranges.length/3,0);

const w=fs.openSync(OUT,"w");
fs.writeSync(w,header); fs.writeSync(w,Buffer.from(frag.buffer,frag.byteOffset,frag.length));
// equ: pos 임시파일을 스트리밍하며 양자화 기록
{ const rd=fs.openSync(tmpPos,"r"); const CH=1<<20; const b=Buffer.allocUnsafe(CH); const outb=Buffer.allocUnsafe((CH/12|0)*6); let rem=vertN*12;
  while(rem>0){ const nb=fs.readSync(rd,b,0,Math.min(CH-CH%12,rem),null); if(nb<=0)break; let oo=0;
    for(let o=0;o+12<=nb;o+=12){ const qx=Math.round((((b.readFloatLE(o)+refX)-ox)-qmnx)/qsx), qy=Math.round((((b.readFloatLE(o+4)+refY)-oy)-qmny)/qsy), qz=Math.round((((b.readFloatLE(o+8)+refZ)-oz)-qmnz)/qsz);
      outb.writeUInt16LE(qx&65535,oo);outb.writeUInt16LE(qy&65535,oo+2);outb.writeUInt16LE(qz&65535,oo+4); oo+=6; }
    fs.writeSync(w,outb,0,oo); rem-=nb; }
  fs.closeSync(rd); }
// col: 그대로 스트리밍 복사
{ const rd=fs.openSync(tmpCol,"r"); const CH=1<<20; const b=Buffer.allocUnsafe(CH); let rem=vertN*3;
  while(rem>0){ const nb=fs.readSync(rd,b,0,Math.min(CH,rem),null); if(nb<=0)break; fs.writeSync(w,b,0,nb); rem-=nb; } fs.closeSync(rd); }
fs.writeSync(w,rcBuf); fs.writeSync(w,rngBuf);
fs.closeSync(w);
try{ fs.unlinkSync(tmpPos); fs.unlinkSync(tmpCol); }catch{}
const outMB=(fs.statSync(OUT).size/1048576).toFixed(1);
process.stderr.write(`저장: ${OUT} ${outMB}MB 엣지세그먼트:${vertN/2} 요소범위:${ranges.length/3} origin:[${ox|0},${oy|0},${oz|0}] 총 ${((Date.now()-t0)/1000).toFixed(1)}s\n`);
