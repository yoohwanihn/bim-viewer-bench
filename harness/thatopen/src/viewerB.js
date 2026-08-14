import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import * as FRAGS from "@thatopen/fragments";
import Stats from "stats.js";

const qs = new URLSearchParams(location.search);
const modelName = qs.get("model") || "용담본댐";
const fragUrl = `./data/${encodeURIComponent(modelName)}.frag`;

const hud = document.getElementById("hud");
const log = (k, v) => { const el = document.getElementById(k); if (el) el.textContent = v; };

// --- three scene ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14181d);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 1e6);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);
scene.add(new THREE.AmbientLight(0xffffff, 1.2));
const dir = new THREE.DirectionalLight(0xffffff, 2.0); dir.position.set(1, 2, 1); scene.add(dir);
const controls = new OrbitControls(camera, renderer.domElement);
controls.addEventListener("change", () => { needsFragUpdate = true; });
addEventListener("resize", () => { camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

// --- FPS ---
const stats = new Stats(); stats.showPanel(0); document.body.appendChild(stats.dom);

let needsFragUpdate = true;
// 워커 자체 호스팅(폐쇄망·보안성 대응) — unpkg CDN fetch 대신 로컬 서빙. node sync-worker.mjs로 동기화.
const workerURL = new URL("./fragments-worker.mjs", import.meta.url).href;
const fragments = new FRAGS.FragmentsModels(workerURL);

async function main() {
  const tFetch0 = performance.now();
  const buf = await (await fetch(fragUrl)).arrayBuffer();
  const tFetch = performance.now() - tFetch0;
  log("size", (buf.byteLength/1048576).toFixed(2) + " MB");
  log("download", tFetch.toFixed(0) + " ms");

  const tLoad0 = performance.now();
  const model = await fragments.load(buf, { modelId: modelName });
  model.useCamera(camera);
  scene.add(model.object);
  await fragments.update(true);
  const tLoad = performance.now() - tLoad0;
  log("load", tLoad.toFixed(0) + " ms");

  // frame camera to bbox
  const box = model.box || new THREE.Box3().setFromObject(model.object);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length() || 100;
  camera.position.copy(center).add(new THREE.Vector3(size*0.6, size*0.5, size*0.6));
  controls.target.copy(center); controls.update();
  camera.near = size/1000; camera.far = size*10; camera.updateProjectionMatrix();

  log("tti", (performance.now() - tFetch0).toFixed(0) + " ms (fetch→interactive)");
  document.getElementById("status").textContent = "READY — 마우스로 회전하며 FPS 확인";
}

function animate() {
  stats.begin();
  if (needsFragUpdate) { fragments.update(); needsFragUpdate = false; }
  controls.update();
  renderer.render(scene, camera);
  log("tris", renderer.info.render.triangles.toLocaleString());
  log("calls", renderer.info.render.calls.toString());
  const m = performance.memory;
  if (m) log("heap", (m.usedJSHeapSize/1048576).toFixed(0) + " MB");
  stats.end();
  requestAnimationFrame(animate);
}
animate();
main().catch(e => { document.getElementById("status").textContent = "ERROR: " + e.message; console.error(e); });
