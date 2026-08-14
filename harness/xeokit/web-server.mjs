import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve("web");
const XKT = path.resolve("../../converted/xkt");
const PORT = 8092;
const MIME = { ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8",
  ".xkt":"application/octet-stream", ".json":"application/json" };

function send(res, fp) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", MIME[path.extname(fp)] || "application/octet-stream");
  res.setHeader("Content-Length", fs.statSync(fp).size);
  fs.createReadStream(fp).pipe(res);
}

http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");  // 허브(8090)의 준비상태 체크 허용
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/viewerX.html";
  // 변환 산출물 직접 서빙: /data/<name>.xkt → ../../converted/xkt
  if (p.startsWith("/data/")) {
    const xf = path.join(XKT, p.slice("/data/".length));
    if (xf.startsWith(XKT) && fs.existsSync(xf)) return send(res, xf);
    res.writeHead(404); return res.end("xkt not ready (변환 진행 중일 수 있음)");
  }
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); return res.end("404"); }
  send(res, fp);
}).listen(PORT, () => console.log("xeokit http://localhost:" + PORT));
