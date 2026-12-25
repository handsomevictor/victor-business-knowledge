// 本机预览：只监听 127.0.0.1。用法：npm run preview，再打开 http://127.0.0.1:4173
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", process.env.SITE_DIR || "site");
const TYPE = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
export function serve(port) {
  return new Promise((ok, no) => {
    const s = http.createServer((q, r) => {
      const f = path.join(SITE, path.normalize(decodeURIComponent(new URL(q.url, "http://x").pathname)).replace(/\/$/, "/index.html"));
      if (!f.startsWith(SITE + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end("404"); }
      r.writeHead(200, { "content-type": TYPE[path.extname(f)] || "application/octet-stream", "cache-control": "no-store" }); fs.createReadStream(f).pipe(r);
    });
    s.on("error", no); s.listen(port, "127.0.0.1", () => ok(s));
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await serve(4173); console.log("打开 http://127.0.0.1:4173 （按 Ctrl+C 停止）"); }
