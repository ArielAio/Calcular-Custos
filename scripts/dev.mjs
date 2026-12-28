// Servidor local com dados em memória. Códigos de teste: ARIEL-TESTE e ELISA-TESTE.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createHandler, hashCode } from "../lib/handler.js";
import { createMemoryStore } from "../lib/memory-store.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.env.PORT) || 4173;
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};
const handle = createHandler({
  store: createMemoryStore(),
  codeHashes: { ariel: hashCode("ARIEL-TESTE"), elisa: hashCode("ELISA-TESTE") },
});

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");

  if (pathname === "/api/budget") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await handle(
      new Request(`http://localhost${pathname}`, {
        method: req.method,
        headers: { authorization: req.headers.authorization ?? "" },
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    return res.end(await response.text());
  }

  try {
    const file = join(root, normalize(pathname === "/" ? "/index.html" : pathname));
    const type = types[extname(file)];
    if (!type) throw new Error("Tipo não servido");
    const content = await readFile(file);
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(content);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
