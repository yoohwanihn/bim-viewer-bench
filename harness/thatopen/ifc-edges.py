#!/usr/bin/env python3
# IFC → 외곽선 → .fragx (ver4)  [근본 해결판]
# build-fragx.js와 동일한 "정점 법선 연속성" 알고리즘을 ifcopenshell(네이티브, wasm32 4GB 벽 없음)로 이식.
#   - no-normals=False + weld-vertices=False → exporter의 정점 법선(하드엣지에서 분리) 확보
#   - 위치 기준 재용접 후, 공유 엣지의 두 면 법선이 불연속(각>임계)이거나 경계(1면)면 그린다 → CAD/xeokit식
# 기존 .frag(=@thatopen/fragments 산출)과 합쳐 .fragx 생성.
import sys, time, struct
import numpy as np
import ifcopenshell, ifcopenshell.geom as geom

IFC   = sys.argv[1]
FRAG  = sys.argv[2]
OUT   = sys.argv[3]
SMOOTH_DEG = float(sys.argv[4]) if len(sys.argv) > 4 else 30.0
THREADS    = int(sys.argv[5]) if len(sys.argv) > 5 else 8
smooth_cos = np.cos(np.deg2rad(SMOOTH_DEG))
WELD = 10.0   # 위치 용접 정밀도(좌표 mm 기준 round(x*10)/10 = 0.1mm)

t0 = time.time()
f = ifcopenshell.open(IFC)
print(f"opened {time.time()-t0:.1f}s schema={f.schema}", flush=True)
s = geom.settings()
s.set("use-world-coords", True)
s.set("no-normals", False)     # 정점 법선 생성(스무딩 판정용)
s.set("weld-vertices", False)  # 면별 정점 → 하드엣지에서 법선 분리 유지

# ── 요소별 feature-edge (build-fragx.js buildEdges 포팅) ──
def build_edges(pos, nor, tris):
    # pos:(nv,3) Z-up world, nor:(nv,3) 정점 법선, tris:(nt,3) 인덱스
    # 위치 용접 → 원본정점 → 용접ID
    key = np.round(pos * WELD).astype(np.int64)
    _, welded = np.unique(key, axis=0, return_inverse=True)  # welded[origVert]=용접ID
    welded = welded.astype(np.int64)
    nt = tris.shape[0]
    # 삼각형 3엣지: 원본정점쌍 (oa,ob), 용접쌍 정렬
    oa = np.empty(nt*3, np.int64); ob = np.empty(nt*3, np.int64)
    oa[0::3]=tris[:,0]; ob[0::3]=tris[:,1]
    oa[1::3]=tris[:,1]; ob[1::3]=tris[:,2]
    oa[2::3]=tris[:,2]; ob[2::3]=tris[:,0]
    wa = welded[oa]; wb = welded[ob]
    # 용접쌍 정렬 + 그에 맞춰 원본정점(vMin,vMax) 정렬
    swap = wa > wb
    i1 = np.where(swap, wb, wa); i2 = np.where(swap, wa, wb)
    vMin = np.where(swap, ob, oa); vMax = np.where(swap, oa, ob)  # 원본정점(법선 비교용)
    # 엣지(i1,i2)로 그룹핑
    order = np.lexsort((i2, i1))
    i1o=i1[order]; i2o=i2[order]; vmino=vMin[order]; vmaxo=vMax[order]
    same = (i1o[1:]==i1o[:-1]) & (i2o[1:]==i2o[:-1])
    gstart = np.concatenate(([0], np.nonzero(~same)[0]+1))
    gend   = np.concatenate((gstart[1:], [len(i1o)]))
    keep_i1=[]; keep_i2=[]
    for gs, ge in zip(gstart, gend):
        cnt = ge-gs
        if cnt == 1:
            keep_i1.append(i1o[gs]); keep_i2.append(i2o[gs])          # 경계 엣지
        else:
            # 두 면(첫 두 개)의 공유 정점 법선 연속성
            a0,a1 = vmino[gs], vmino[gs+1]   # 같은 용접위치(i1)의 두 원본정점
            b0,b1 = vmaxo[gs], vmaxo[gs+1]   # 같은 용접위치(i2)의 두 원본정점
            d1 = nor[a0,0]*nor[a1,0]+nor[a0,1]*nor[a1,1]+nor[a0,2]*nor[a1,2]
            d2 = nor[b0,0]*nor[b1,0]+nor[b0,1]*nor[b1,1]+nor[b0,2]*nor[b1,2]
            if d1 < smooth_cos or d2 < smooth_cos:                     # 불연속 → 진짜 모서리
                keep_i1.append(i1o[gs]); keep_i2.append(i2o[gs])
    if not keep_i1:
        return None
    # 용접ID → 대표 위치(원본정점 하나의 위치). welded 역매핑: 각 용접ID의 첫 원본정점
    uniq_ids, first_orig = np.unique(welded, return_index=True)
    rep = np.zeros(uniq_ids.max()+1, np.int64); rep[uniq_ids]=first_orig
    k1 = rep[np.array(keep_i1)]; k2 = rep[np.array(keep_i2)]
    return pos[k1], pos[k2]

it = geom.iterator(s, f, THREADS)
if not it.initialize():
    print("iterator init 실패"); sys.exit(1)

seg_chunks=[]; ranges=[]; vert_total=0; done=0
gmin=np.array([1e30]*3); gmax=np.array([-1e30]*3)
while True:
    sh = it.get(); g = sh.geometry
    v = np.asarray(g.verts, np.float64).reshape(-1,3)
    fc = np.asarray(g.faces, np.int64).reshape(-1,3)
    nr = np.asarray(g.normals, np.float64).reshape(-1,3) if len(g.normals) else None
    if nr is not None and v.shape[0] and fc.shape[0]:
        gmin=np.minimum(gmin, v.min(0)); gmax=np.maximum(gmax, v.max(0))
        res = build_edges(v, nr, fc)
        if res is not None:
            p0,p1 = res
            seg = np.empty((p0.shape[0]*2,3), np.float64)
            seg[0::2]=p0; seg[1::2]=p1
            seg_chunks.append((sh.id, seg))
            vert_total += seg.shape[0]
    done += 1
    if done % 20000 == 0:
        print(f"  ...{done} elems, {vert_total} edge-verts ({time.time()-t0:.0f}s)", flush=True)
    if not it.next(): break

print(f"파싱완료 {done} elems, {vert_total} edge-verts ({time.time()-t0:.1f}s)", flush=True)

# Z-up world → three.js Y-up (x,z,-y), origin(=Y-up bbox 중심) 상대
def yup(p):
    o=np.empty_like(p); o[:,0]=p[:,0]; o[:,1]=p[:,2]; o[:,2]=-p[:,1]; return o
ymin=np.array([gmin[0],gmin[2],-gmax[1]]); ymax=np.array([gmax[0],gmax[2],-gmin[1]])
origin=(ymin+ymax)*0.5

segs=[]; ranges=[]
for eid, seg in seg_chunks:
    ys = yup(seg) - origin
    ranges.append((eid, sum(x.shape[0] for x in segs), ys.shape[0]))
    segs.append(ys.astype(np.float32))
segs = np.concatenate(segs,0) if segs else np.zeros((0,3),np.float32)
vertN = segs.shape[0]

# Uint16 양자화
if vertN:
    qmin=segs.min(0); qmax=segs.max(0)
else:
    qmin=np.zeros(3,np.float32); qmax=np.ones(3,np.float32)
qscale=(qmax-qmin)/65535.0; qscale[qscale==0]=1
equ=np.round((segs-qmin)/qscale).astype(np.uint16) if vertN else np.zeros((0,3),np.uint16)
col=np.full((vertN,3), int(round(0.78*0.5*255)), np.uint8)
rng=np.array(ranges,np.uint32).reshape(-1)

with open(FRAG,"rb") as fr: frag=fr.read()
hdr=bytearray(64); hdr[0:4]=b"FRGX"
struct.pack_into("<I",hdr,4,4)
struct.pack_into("<ddd",hdr,8,*origin)
struct.pack_into("<I",hdr,32,len(frag)); struct.pack_into("<I",hdr,36,vertN)
struct.pack_into("<fff",hdr,40,*qmin); struct.pack_into("<fff",hdr,52,*qscale)
with open(OUT,"wb") as w:
    w.write(hdr); w.write(frag); w.write(equ.tobytes()); w.write(col.tobytes())
    w.write(struct.pack("<I",len(ranges))); w.write(rng.tobytes())
import os
print(f"저장: {OUT} {os.path.getsize(OUT)/1048576:.1f}MB 엣지세그먼트:{vertN//2} 요소범위:{len(ranges)} origin:{origin.astype(int).tolist()} 총 {time.time()-t0:.1f}s", flush=True)
