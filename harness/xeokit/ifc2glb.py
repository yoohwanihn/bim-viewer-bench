#!/usr/bin/env python3
# IFC → glb (glTF binary) : ifcopenshell 네이티브(C++, 64비트) 직렬화기 사용.
# web-ifc(wasm32)의 4GB 주소공간 한계를 우회 → 2GB 단일 IFC도 호스트 RAM 한도 내에서 변환.
# 산출 glb는 convert2xkt(glTF 파서)로 넘겨 .xkt를 만든다.
import sys, time
import ifcopenshell
import ifcopenshell.geom as geom

ifc_path = sys.argv[1]
out_glb  = sys.argv[2]
threads  = int(sys.argv[3]) if len(sys.argv) > 3 else 8

t0 = time.time()
print(f"open: {ifc_path}", flush=True)
f = ifcopenshell.open(ifc_path)                     # 2GB는 여기서 RAM 크게 소모(네이티브, 4GB 벽 없음)
print(f"opened in {time.time()-t0:.1f}s, schema={f.schema}", flush=True)

gs = geom.settings()
gs.set("use-world-coords", True)                    # 월드 좌표(뷰어 정렬용)
gs.set("weld-vertices", True)
gs.set("apply-default-materials", True)

ss = geom.serializer_settings()

sr = geom.serializers.gltf(out_glb, gs, ss)
sr.setFile(f)
sr.writeHeader()

it = geom.iterator(gs, f, threads)
ok = it.initialize()
n = 0
if ok:
    while True:
        sr.write(it.get())
        n += 1
        if n % 20000 == 0:
            print(f"  ...{n} elems  {time.time()-t0:.0f}s", flush=True)
        if not it.next():
            break
sr.finalize()
import os
mb = os.path.getsize(out_glb)/1048576 if os.path.exists(out_glb) else 0
print(f"DONE elems={n} glb={mb:.1f}MB  {time.time()-t0:.1f}s", flush=True)
