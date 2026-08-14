#!/usr/bin/env python3
# glb(ifcopenshell 네이티브 산출물)에서 외곽선을 추출해 기존 .frag과 합쳐 .fragx(ver4)를 만든다.
# web-ifc(wasm32 4GB 벽)를 우회 — 2GB급 모델의 외곽선을 재파싱 없이 생성.
# 알고리즘: 요소별로 면 법선을 계산해 인접 두 면의 dihedral 각이 임계 초과(=진짜 모서리)이거나
#           경계(1면) 엣지만 그린다(= xeokit/CAD식 feature edge). 좌표는 origin 상대 Uint16 양자화.
import struct, json, mmap, sys, time
import numpy as np

GLB   = sys.argv[1] if len(sys.argv) > 1 else "../kac-run/kac-merged-2gb.glb"
FRAG  = sys.argv[2] if len(sys.argv) > 2 else "../../converted/fragments/kac-merged-2gb.frag"
OUT   = sys.argv[3] if len(sys.argv) > 3 else "web/data/kac-merged-2gb.fragx"
SMOOTH_DEG = float(sys.argv[4]) if len(sys.argv) > 4 else 30.0
smooth_cos = np.cos(np.deg2rad(SMOOTH_DEG))

t0 = time.time()
f = open(GLB, "rb")
f.read(12)
jlen = struct.unpack("<I", f.read(4))[0]; f.read(4)
J = json.loads(f.read(jlen))
blen = struct.unpack("<I", f.read(4))[0]; f.read(4)  # BIN chunk header(len 오버플로 무시)
BIN = f.tell()
mm = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
ACC = J["accessors"]; BV = J["bufferViews"]; MESHES = J["meshes"]
print(f"glb: {len(MESHES)} meshes, BIN@{BIN}", flush=True)

def acc_bytes(idx):
    a = ACC[idx]; v = BV[a["bufferView"]]
    off = BIN + v.get("byteOffset", 0) + a.get("byteOffset", 0)
    return a, off

CT_NP = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}
COMPS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}

# ifcopenshell glb는 IFC 네이티브 Z-up, fragments는 three.js Y-up → (x,y,z)→(x,z,-y) 변환 필요.
def to_yup(p):  # p: (n,3)
    out = np.empty_like(p)
    out[:, 0] = p[:, 0]; out[:, 1] = p[:, 2]; out[:, 2] = -p[:, 1]
    return out

def read_pos(idx):
    a, off = acc_bytes(idx)
    n = a["count"]
    p = np.frombuffer(mm, dtype=np.float32, count=n*3, offset=off).reshape(n, 3)
    return to_yup(p.astype(np.float64))

def read_idx(idx):
    a, off = acc_bytes(idx)
    n = a["count"]
    dt = CT_NP[a["componentType"]]
    return np.frombuffer(mm, dtype=dt, count=n, offset=off).astype(np.uint32)

# ── Pass 1: 전역 bbox (POSITION accessor의 min/max 우선 사용 → 빠름) ──
gmin = np.array([ 1e30]*3, np.float64)
gmax = np.array([-1e30]*3, np.float64)
for m in MESHES:
    a = ACC[m["primitives"][0]["attributes"]["POSITION"]]
    if "min" in a and "max" in a:
        mn, mx = a["min"], a["max"]
        # Z-up min/max → Y-up 박스 코너 재계산: newX=x, newY=z, newZ=-y
        tmn = [mn[0], mn[2], -mx[1]]; tmx = [mx[0], mx[2], -mn[1]]
        gmin = np.minimum(gmin, tmn); gmax = np.maximum(gmax, tmx)
    else:
        p = read_pos(m["primitives"][0]["attributes"]["POSITION"])
        gmin = np.minimum(gmin, p.min(0)); gmax = np.maximum(gmax, p.max(0))
origin = (gmin + gmax) * 0.5
print(f"origin={origin.round(1).tolist()}  ({time.time()-t0:.1f}s)", flush=True)

# ── Pass 2: 요소별 feature edge ──
seg_chunks = []   # 각 요소의 엣지 세그먼트 (origin 상대 float32, shape (k,3))
ranges = []       # ver4 요소별 범위 [meshIndex, vertStart, vertCount] (엣지 숨김용; 여기선 mesh 순번)
vert_total = 0
done = 0
for mi, m in enumerate(MESHES):
    pr = m["primitives"][0]
    if "indices" not in pr:
        continue
    pos = read_pos(pr["attributes"]["POSITION"]).astype(np.float64)
    idx = read_idx(pr["indices"])
    if idx.size < 3:
        continue
    tris = idx.reshape(-1, 3)
    # 면 법선
    v0 = pos[tris[:, 0]]; v1 = pos[tris[:, 1]]; v2 = pos[tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    ln = np.linalg.norm(fn, axis=1, keepdims=True); ln[ln == 0] = 1
    fn = fn / ln
    # 삼각형별 3개 엣지 (정렬된 정점쌍) + 소속 면
    e = np.empty((tris.shape[0]*3, 2), np.uint32)
    e[0::3] = tris[:, [0, 1]]; e[1::3] = tris[:, [1, 2]]; e[2::3] = tris[:, [2, 0]]
    e.sort(axis=1)
    face_of = np.repeat(np.arange(tris.shape[0]), 3)
    # 엣지 그룹핑
    order = np.lexsort((e[:, 1], e[:, 0]))
    es = e[order]; fs = face_of[order]
    # 같은 엣지 경계 찾기
    same = np.all(es[1:] == es[:-1], axis=1)
    grp_start = np.concatenate(([0], np.nonzero(~same)[0] + 1))
    grp_end = np.concatenate((grp_start[1:], [len(es)]))
    keep_edges = []
    for gs, ge in zip(grp_start, grp_end):
        cnt = ge - gs
        if cnt == 1:
            keep_edges.append(es[gs])              # 경계 엣지 → 그림
        else:
            # 인접 두 면(첫 두 개)의 dihedral
            f0 = fs[gs]; f1 = fs[gs+1]
            if np.dot(fn[f0], fn[f1]) < smooth_cos: # 불연속 → 진짜 모서리
                keep_edges.append(es[gs])
    if not keep_edges:
        continue
    ke = np.array(keep_edges, np.uint32)
    p0 = pos[ke[:, 0]] - origin; p1 = pos[ke[:, 1]] - origin
    seg = np.empty((ke.shape[0]*2, 3), np.float32)
    seg[0::2] = p0; seg[1::2] = p1
    seg_chunks.append(seg)
    ranges.append((mi, vert_total, seg.shape[0]))
    vert_total += seg.shape[0]
    done += 1
    if done % 20000 == 0:
        print(f"  ...{done} elems, {vert_total} edge-verts ({time.time()-t0:.0f}s)", flush=True)

if seg_chunks:
    segs = np.concatenate(seg_chunks, axis=0)
else:
    segs = np.zeros((0, 3), np.float32)
vertN = segs.shape[0]
print(f"엣지 세그먼트: {vertN//2}  요소범위: {len(ranges)}  ({time.time()-t0:.1f}s)", flush=True)

# ── Uint16 양자화 (origin 상대 좌표의 축별 min/max) ──
if vertN:
    qmin = segs.min(0); qmax = segs.max(0)
else:
    qmin = np.zeros(3, np.float32); qmax = np.ones(3, np.float32)
qscale = (qmax - qmin) / 65535.0
qscale[qscale == 0] = 1
equ = np.round((segs - qmin) / qscale).astype(np.uint16) if vertN else np.zeros((0,3), np.uint16)
# 엣지 색(요소별 표면색은 glb에 없음 → CAD식 균일 회색 0.78*0.5)
col = np.full((vertN, 3), int(round(0.78*0.5*255)), np.uint8)
rng = np.array(ranges, np.uint32).reshape(-1)  # [mi,start,count,...]

# ── .frag 읽어 헤더+합치기 (ver4) ──
with open(FRAG, "rb") as fr:
    frag = fr.read()
hdr = bytearray(64)
hdr[0:4] = b"FRGX"
struct.pack_into("<I", hdr, 4, 4)                 # ver 4
struct.pack_into("<ddd", hdr, 8, *origin)          # origin f64×3
struct.pack_into("<I", hdr, 32, len(frag))         # fragLen
struct.pack_into("<I", hdr, 36, vertN)             # vertN
struct.pack_into("<fff", hdr, 40, *qmin)           # qmin
struct.pack_into("<fff", hdr, 52, *qscale)         # qscale
rc = struct.pack("<I", len(ranges))
with open(OUT, "wb") as w:
    w.write(hdr); w.write(frag)
    w.write(equ.tobytes()); w.write(col.tobytes())
    w.write(rc); w.write(rng.tobytes())
import os
print(f"저장: {OUT}  {os.path.getsize(OUT)/1048576:.1f}MB  정점:{vertN} 요소범위:{len(ranges)} origin:{origin.astype(int).tolist()}  총 {time.time()-t0:.1f}s", flush=True)
