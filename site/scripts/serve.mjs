// Tiny static file server for the e2e builds: node scripts/serve.mjs <dir> <port>.
// `astro preview` allows one instance per project, and the e2e run needs four.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

const [dir, port] = [resolve(process.argv[2] ?? "dist"), Number(process.argv[3] ?? 4321)];
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".csv": "text/csv", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain", ".xml": "application/xml",
};

createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname));
  const candidates = path.endsWith("/") ? [join(path, "index.html")] : [path, join(path, "index.html"), path + ".html"];
  for (const candidate of candidates) {
    const file = join(dir, candidate);
    if (!file.startsWith(dir)) break;
    try {
      const body = await readFile(file);
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      return response.end(body);
    } catch {}
  }
  response.writeHead(404, { "content-type": "text/plain" }).end("Not found");
}).listen(port, () => console.log(`serving ${dir} on ${port}`));
