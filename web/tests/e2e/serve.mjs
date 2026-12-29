import { readFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { extname, resolve, sep } from "node:path";
import { isSoundEffectPath } from "../../src/lib/sound-effects.ts";

const root = resolve("out");
const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const origin = "http://127.0.0.1:3472";
const api = "http://127.0.0.1:3473";
const routes = new Set([
  "/api/overview",
  "/api/catalog",
  "/api/check",
  "/api/admin",
  "/auth/start",
  "/auth/logout",
]);
const overviewPages = new Set(["/", "/records", "/review"]);
const pages = new Map([
  ["/", "index.html"],
  ["/review", "review.html"],
  ["/records", "records.html"],
  ["/practice", "practice.html"],
  ["/practice/result", "practice/result.html"],
  ["/login", "login.html"],
  ["/admin", "admin.html"],
]);

// Give each browser session its own test IP to exercise the real API rate limiter.
const clients = new Map();
function upstreamHeaders(req) {
  const cookie = req.headers.cookie || "";
  if (!clients.has(cookie)) clients.set(cookie, `192.0.2.${clients.size + 1}`);
  const account = req.headers["x-learn-account"];
  return {
    cookie,
    "X-Learn-Token": process.env.LEARN_ORIGIN_TOKEN,
    "CF-Connecting-IP": clients.get(cookie),
    ...(account && { "X-Learn-Account": account }),
    ...(req.method === "POST" && {
      Origin: "https://learn.taskly.iy0306.com",
      "Content-Type": req.headers["content-type"] || "application/json",
    }),
  };
}

// Keep the production origin token out of the browser. The local Go test binary
// substitutes only the identity provider, leaving authorization and storage intact.
createServer(async (req, res) => {
  try {
    if (req.headers.origin && req.headers.origin !== origin) return res.writeHead(403).end();
    const { pathname, search } = new URL(req.url, origin);
    if (pathname.startsWith("/lesson-media/")) return res.writeHead(404).end();
    if (routes.has(pathname)) {
      const upstream = request(
        api + pathname + search,
        { method: req.method, headers: upstreamHeaders(req) },
        (response) => {
          res.writeHead(response.statusCode, response.headers);
          response.pipe(res);
        },
      );
      upstream.on("error", () => res.writeHead(502).end());
      req.pipe(upstream);
      return;
    }
    const file = pages.get(pathname) ?? `.${decodeURIComponent(pathname)}`;
    const path = resolve(root, file);
    if (!path.startsWith(root + sep)) return res.writeHead(404).end();
    if (
      !path.startsWith(resolve(root, "_next/static") + sep) &&
      !isSoundEffectPath(pathname) &&
      path !== resolve(root, "login.html") &&
      path !== resolve(root, "icon.svg") &&
      path !== resolve(root, "learn-offline-sw.js")
    ) {
      const admin = path.startsWith(resolve(root, "admin"));
      const session = await fetch(`${api}/auth/session`, { headers: upstreamHeaders(req) });
      if (session.status === 401)
        return res.writeHead(303, { Location: admin ? "/login?returnTo=admin" : "/login" }).end();
      if (!session.ok) return res.writeHead(503).end();
      const user = await session.json();
      if (admin && !user.admin)
        return res.writeHead(303, { Location: "/login?error=forbidden" }).end();
    }
    const body = await readFile(path);
    res.writeHead(200, {
      "Cache-Control": "private, no-store",
      "content-type": types[extname(path)] || "application/octet-stream",
      ...(req.method === "GET" &&
        overviewPages.has(pathname) && {
          Link: "</api/overview>; rel=preload; as=fetch; crossorigin=use-credentials",
        }),
    });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(3472, "127.0.0.1");
