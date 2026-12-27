import { readFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { extname, resolve, sep } from "node:path";

const root = resolve("out");
const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

// Serve exported pages and the local Go API at a single origin, without cloud credentials.
createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    // The test proxy models a successful Access check. The browser never gets the token.
    const admin = pathname === "/api/admin" && req.method === "GET";
    if (admin || pathname === "/api/catalog" || pathname === "/api/check") {
      const upstream = request(
        {
          host: "127.0.0.1",
          port: 3473,
          path: pathname,
          method: req.method,
          headers: {
            "content-type": req.headers["content-type"] || "application/json",
            ...(admin && { authorization: `Bearer ${process.env.LEARN_ADMIN_TOKEN}` }),
          },
        },
        (response) => {
          res.writeHead(response.statusCode, response.headers);
          response.pipe(res);
        },
      );
      upstream.on("error", () => res.writeHead(502).end());
      req.pipe(upstream);
      return;
    }
    const file =
      pathname === "/"
        ? "index.html"
        : pathname === "/admin"
          ? "admin.html"
          : `.${decodeURIComponent(pathname)}`;
    const path = resolve(root, file);
    if (!path.startsWith(root + sep)) return res.writeHead(404).end();
    const body = await readFile(path);
    res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(3472, "127.0.0.1");
