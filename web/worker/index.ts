import type { InferEnv } from "cf/config";
import type config from "../cloudflare.config";
import { apiOrigin, siteOrigin } from "../src/lib/origins";
import { isSoundEffectPath } from "../src/lib/sound-effects";
import { discoveryLink, publicDiscovery } from "./discovery";
import { learnMcp } from "./mcp";

type Bindings = Partial<InferEnv<typeof config.worker>>;
const maxBytes = 8192;
const webRevision = process.env.LEARN_WEB_REVISION;
const revisionPattern = /^[a-f0-9]{40}$/;
const versionedStatic =
  /^\/__learn\/[a-f0-9]{40}\/_next\/static\/[\w./~-]+\.(?:js|css|woff2|svg|webp|png)$/;
const responseHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};
const jsonType = /^application\/json(?:\s*;\s*charset=utf-8)?$/i;

function failure(status: number, error: string) {
  return Response.json({ error }, { status, headers: responseHeaders });
}

function withRetryAfter(upstream: Response, response: Response) {
  const retry = upstream.headers.get("Retry-After");
  if (upstream.status === 429 && retry && /^[0-9]{1,4}$/.test(retry))
    response.headers.set("Retry-After", retry);
  return response;
}

async function authRateLimit(request: Request, upstream: Response) {
  // Only the retry delay is public, even if the upstream sends a cookie or a redirect.
  await upstream.body?.cancel().catch(() => undefined);
  return withRetryAfter(upstream, pageError(request, 429));
}

// A chunked POST may omit Content-Length. Enforce the Go API's limit while reading.
async function readBody(request: Request) {
  if (Number(request.headers.get("Content-Length")) > maxBytes) return null;
  const stream = request.body?.getReader();
  if (!stream) return new Uint8Array();
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  while (true) {
    const chunk = await stream.read();
    if (chunk.done) return bytes.subarray(0, size);
    if (size + chunk.value.length > maxBytes) {
      await stream.cancel();
      return null;
    }
    bytes.set(chunk.value, size);
    size += chunk.value.length;
  }
}

const apiHost = new URL(apiOrigin).hostname;
const overviewPath = "/api/overview";
const overviewPages = new Set([
  "/",
  "/index.html",
  "/review",
  "/review/",
  "/review.html",
  "/records",
  "/records/",
  "/records.html",
]);

function methodNotAllowed(allow: string) {
  const response = failure(405, "method_not_allowed");
  response.headers.set("Allow", allow);
  return response;
}

function preflight(request: Request, method: "GET" | "POST") {
  const names =
    request.headers
      .get("Access-Control-Request-Headers")
      ?.toLowerCase()
      .split(",")
      .map((name) => name.trim()) ?? [];
  if (
    request.headers.get("Access-Control-Request-Method") !== method ||
    !names.every((name) => name === "content-type" || name === "x-learn-account") ||
    (method === "POST" && !names.includes("content-type"))
  )
    return failure(403, "forbidden");
  return new Response(null, {
    status: 204,
    headers: {
      ...responseHeaders,
      "Access-Control-Allow-Origin": siteOrigin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": method,
      "Access-Control-Allow-Headers": "Content-Type, X-Learn-Account",
      "Access-Control-Max-Age": "600",
      Vary: "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
    },
  });
}

function transient(status: number) {
  return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 524);
}

const pageRetryDelays = [300, 1000, 2500];

async function retryRead(
  read: (last: boolean) => Promise<Response>,
  delays = [300],
  deadline = Infinity,
) {
  for (const delay of delays) {
    if (Date.now() + delay >= deadline) break;
    try {
      const response = await read(false);
      if (!transient(response.status) || Date.now() + delay >= deadline) return response;
      void response.body?.cancel().catch(() => undefined);
    } catch (error) {
      if (Date.now() + delay >= deadline) throw error;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, delay));
  }
  return read(true);
}

function originRead(
  path: string,
  headers: Headers | undefined,
  firstTimeout: number,
  totalTimeout: number,
  delays?: number[],
) {
  const deadline = Date.now() + totalTimeout;
  return retryRead(
    (last) => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new DOMException("Origin read timed out", "TimeoutError");
      return fetch(service + path, {
        method: "GET",
        headers,
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(last ? remaining : Math.min(firstTimeout, remaining)),
      });
    },
    delays,
    deadline,
  );
}

function pageUnavailable(
  request: Request,
  source: "session check" | "static assets",
  status?: number,
) {
  console.warn("Taskly Learn page temporarily unavailable", source, status ?? "no response");
  return pageError(request, 503);
}

function pageError(request: Request, status: 429 | 503) {
  const limited = status === 429;
  const headers = limited ? responseHeaders : { ...responseHeaders, "Retry-After": "2" };
  const document =
    request.headers.get("RSC") !== "1" &&
    (request.headers.get("Sec-Fetch-Dest") === "document" ||
      request.headers.get("Accept")?.includes("text/html"));
  if (!document)
    return Response.json({ error: limited ? "rate_limited" : "unavailable" }, { status, headers });
  const title = limited ? "アクセスが集中しています" : "Taskly Learn に接続できませんでした";
  const authRoute = new URL(request.url).pathname.startsWith("/auth/");
  const nonce = !limited && !authRoute && request.method === "GET" ? crypto.randomUUID() : null;
  const retry = nonce
    ? `<p id="reconnecting" hidden role="status">接続を確認しています。このページは自動で開き直します。</p>
<script nonce="${nonce}">
try {
  // Keep the retry marker on this history entry across reloads.
  if (!history.state?.learnRetried) {
    history.replaceState({ ...history.state, learnRetried: true }, "");
    document.getElementById("reconnecting").hidden = false;
    setTimeout(() => location.reload(), 2000);
  }
} catch {
  // The link below also works when history state is unavailable.
}
</script>`
    : "";

  return new Response(
    request.method === "HEAD"
      ? null
      : `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Taskly Learn</title>
<style>
:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
main { max-width: 36rem; margin: 10vh auto; padding: 1.5rem; line-height: 1.7; }
</style>
<main>
<h1>${title}</h1>
${retry}
<p>少し待ってから、もう一度お試しください。</p>
<a href="${authRoute ? "/" : ""}">${authRoute ? "学習ページに戻る" : "このページをもう一度開く"}</a>
</main>
</html>`,
    {
      status,
      headers: {
        ...headers,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" +
          (nonce ? `; script-src 'nonce-${nonce}'` : ""),
      },
    },
  );
}

async function health() {
  try {
    const upstream = await originRead("/healthz", undefined, 2500, 4900);
    // Never publish the upstream revision, diagnostics or response body.
    await upstream.body?.cancel();
    if (upstream.status === 200 && jsonType.test(upstream.headers.get("Content-Type") ?? "")) {
      return Response.json({ status: "ok" }, { headers: responseHeaders });
    }
  } catch {
    return failure(503, "unavailable");
  }
  return failure(503, "unavailable");
}

const sessionName = "__Secure-learn_session";
const flowName = "__Host-learn_flow";
const service = "https://api.taskly.iy0306.com/learn";
const sessionPath = "/auth/session";

function cookie(request: Request, name: string) {
  const prefix = `${name}=`;
  const matches = request.headers
    .get("Cookie")
    ?.split(";")
    .map((value) => value.trim())
    .filter((value) => value.startsWith(prefix));
  if (matches?.length !== 1) return;
  const value = matches[0].slice(prefix.length);
  // Only opaque cookie values. Never choose between ambiguous, duplicated names.
  return /^[A-Za-z0-9._~=+-]{1,4096}$/.test(value) ? matches[0] : undefined;
}

function goHeaders(request: Request, env: Bindings, session: string | undefined, auth = false) {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip || !env.LEARN_ORIGIN_TOKEN) return;
  const headers = new Headers({ "CF-Connecting-IP": ip, "X-Learn-Token": env.LEARN_ORIGIN_TOKEN });
  const cookies = [session, auth && cookie(request, flowName)].filter(Boolean);
  if (cookies.length) headers.set("Cookie", cookies.join("; "));
  if (request.method === "POST") headers.set("Origin", siteOrigin);
  const account = request.headers.get("X-Learn-Account");
  if (account) headers.set("X-Learn-Account", account);
  return headers;
}

function allowedLocation(location: string | null, start: boolean) {
  if (!location) return false;
  if (["/", "/login", "/admin", "/login?error=auth"].includes(location)) return true;
  return (
    start &&
    location.startsWith("https://taskly-auth-api.iy0306.com/oauth/authorize?") &&
    !location.includes("#")
  );
}

function redirect(location: string) {
  return new Response(null, { status: 303, headers: { ...responseHeaders, Location: location } });
}

function transferCookies(upstream: Response, response: Response) {
  // Expires contains commas, so Set-Cookie fields must never be split or joined on ",".
  for (const line of upstream.headers.getSetCookie()) {
    const [pair, ...attributes] = line.split(";");
    const name = pair.slice(0, pair.indexOf("="));
    if (name !== sessionName && name !== flowName) continue;
    const flags = attributes.map((attr) => attr.trim().toLowerCase());
    const domains = flags.filter((attr) => attr.startsWith("domain="));
    const scoped =
      name === sessionName
        ? domains.length === 1 &&
          domains[0].replace("domain=.", "domain=") === `domain=${new URL(siteOrigin).hostname}`
        : domains.length === 0;
    if (
      scoped &&
      ["secure", "httponly", "path=/", "samesite=lax"].every((attr) => flags.includes(attr))
    )
      response.headers.append("Set-Cookie", line);
  }
}

async function auth(request: Request, url: URL, env: Bindings) {
  const start = url.pathname === "/auth/start";
  const logout = url.pathname === "/auth/logout";
  if (!start && !logout && url.pathname !== "/auth/callback") return failure(404, "not_found");
  if (request.method !== (logout ? "POST" : "GET"))
    return methodNotAllowed(logout ? "POST" : "GET");
  if (logout && request.headers.get("Origin") !== siteOrigin) return failure(403, "forbidden");
  if (logout && url.search) return failure(400, "invalid_input");
  if (start) {
    const options = new Map([
      ["returnTo", "admin"],
      ["restart", "1"],
    ]);
    for (const [name, value] of url.searchParams) {
      if (options.get(name) !== value) return failure(400, "invalid_input");
      options.delete(name);
    }
  }
  const headers = goHeaders(request, env, cookie(request, sessionName), true);
  if (!headers) return failure(503, "unavailable");
  const path = start ? "/auth/start" : logout ? "/auth/logout" : "/auth/callback";
  try {
    const upstream = await fetch(service + path + url.search, {
      method: request.method,
      headers,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (upstream.status === 429) return authRateLimit(request, upstream);
    await upstream.body?.cancel();
    const location = upstream.headers.get("Location");
    if (
      !(
        (logout && upstream.status === 204) ||
        ((upstream.status === 302 || upstream.status === 303) && allowedLocation(location, start))
      )
    ) {
      return failure(502, "bad_gateway");
    }
    const response = new Response(null, { status: upstream.status, headers: responseHeaders });
    if (location && upstream.status !== 204) response.headers.set("Location", location);
    transferCookies(upstream, response);
    return response;
  } catch {
    return failure(502, "bad_gateway");
  }
}

function publicAsset(path: string) {
  return (
    [
      "/login",
      "/login/",
      "/login.html",
      "/login.txt",
      "/icon.svg",
      "/agent-help.js",
      "/.well-known/agent-skills/index.json",
      "/.well-known/agent-skills/taskly-learn-help/SKILL.md",
      "/robots.txt",
      "/favicon.ico",
      "/social-preview.png",
      "/learn-offline-sw.js",
    ].includes(path) ||
    /^\/login\/__next\.[\w.-]+\.txt$/.test(path) ||
    /^\/_next\/static\/[\w./~-]+\.(?:js|css|woff2|svg|webp|png)$/.test(path)
  );
}

async function authorizePage(request: Request, env: Bindings, admin: boolean) {
  const login = admin ? "/login?returnTo=admin" : "/login";
  const session = cookie(request, sessionName);
  if (!session) return redirect(login);
  const headers = goHeaders(request, env, session);
  if (!headers) return pageUnavailable(request, "session check");
  try {
    const upstream = await originRead(sessionPath, headers, 8000, 11_000, pageRetryDelays);
    if (upstream.status === 429) return authRateLimit(request, upstream);
    if (upstream.status !== 200 || !jsonType.test(upstream.headers.get("Content-Type") ?? "")) {
      await upstream.body?.cancel();
      if (upstream.status === 401) return redirect(login);
      return pageUnavailable(request, "session check", upstream.status);
    }
    const data: unknown = await upstream.json();
    if (!data || typeof data !== "object" || !("admin" in data) || typeof data.admin !== "boolean")
      return pageUnavailable(request, "session check");
    if (admin && !data.admin) return redirect("/login?error=forbidden");
  } catch {
    return pageUnavailable(request, "session check");
  }
}

async function web(request: Request, url: URL, env: Bindings) {
  if (url.pathname.startsWith("/auth/")) return auth(request, url, env);
  if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  if (url.pathname.startsWith("/lesson-media/")) return failure(404, "not_found");
  const versioned = versionedStatic.test(url.pathname);
  const immutable = versioned || isSoundEffectPath(url.pathname);
  // The namespace also holds protected flight data. Only the Worker can request it.
  if (url.pathname.startsWith("/__learn/") && !versioned) return failure(404, "not_found");
  if (!immutable && !publicAsset(url.pathname)) {
    const denied = await authorizePage(request, env, url.pathname.startsWith("/admin"));
    if (denied) return denied;
  }
  const assets = env.ASSETS;
  if (!assets) return pageUnavailable(request, "static assets");
  const readAsset = (target: URL) =>
    retryRead(() => assets.fetch(new Request(target, { method: request.method })), pageRetryDelays);
  let file: Response | undefined;
  let flightRevision: string | undefined;
  try {
    const revision = request.headers.get("X-Deployment-Id");
    if (
      request.headers.get("RSC") === "1" &&
      revision &&
      revisionPattern.test(revision) &&
      url.pathname.endsWith(".txt") &&
      url.pathname !== "/robots.txt"
    ) {
      const flight = new URL(url);
      flight.pathname = `/__learn/${revision}${url.pathname}`;
      const versioned = await readAsset(flight);
      if (versioned.status === 404) {
        await versioned.body?.cancel();
      } else {
        file = versioned;
        if (versioned.ok) flightRevision = revision;
      }
    }
    file ??= await readAsset(url);
    if (file.status >= 500) {
      await file.body?.cancel();
      return pageUnavailable(request, "static assets", file.status);
    }
  } catch {
    return pageUnavailable(request, "static assets");
  }
  const response = new Response(file.body, file);
  // With deploymentId configured, the static Flight payload omits the ID Next.js checks at navigation.
  if (url.pathname === "/login" || url.pathname === "/login/") {
    response.headers.set("Link", discoveryLink);
    response.headers.append("Vary", "Accept");
  }
  const html = file.headers.get("Content-Type")?.startsWith("text/html");
  if (file.ok && html && request.method === "GET" && overviewPages.has(url.pathname)) {
    response.headers.append(
      "Link",
      `<${overviewPath}>; rel=preload; as=fetch; crossorigin=use-credentials`,
    );
  }
  if (flightRevision) response.headers.set("X-Nextjs-Deployment-Id", flightRevision);
  response.headers.set(
    "Cache-Control",
    immutable && file.ok ? "public, max-age=31536000, immutable" : responseHeaders["Cache-Control"],
  );
  if (webRevision && html) {
    response.headers.set("X-Learn-Web-Revision", webRevision);
  }
  response.headers.set("X-Robots-Tag", responseHeaders["X-Robots-Tag"]);
  // Logout is a same-origin form POST. no-referrer would send Origin: null.
  response.headers.set("Referrer-Policy", "same-origin");
  return response;
}

async function proxy(request: Request, env: Bindings, endpoint: string, method: "GET" | "POST") {
  const session = cookie(request, sessionName);
  if (!session) return failure(401, "unauthorized");
  const headers = goHeaders(request, env, session);
  if (!headers) return failure(503, "unavailable");
  const check = method === "POST";
  let body: Uint8Array<ArrayBuffer> | undefined;
  if (check) {
    if (!jsonType.test(request.headers.get("Content-Type") ?? ""))
      return failure(415, "invalid_input");
    const bytes = await readBody(request).catch(() => new Uint8Array());
    if (!bytes) return failure(413, "invalid_input");
    if (!bytes.length) return failure(400, "invalid_input");
    body = bytes;
    headers.set("Content-Type", "application/json");
  }

  try {
    const upstream = check
      ? await fetch(service + endpoint, {
          method,
          headers,
          body,
          redirect: "manual",
          cache: "no-store",
          signal: AbortSignal.timeout(20_000),
        })
      : await originRead(endpoint, headers, 8000, 9500);
    if (upstream.status >= 500)
      console.warn("Taskly Learn API temporarily unavailable", endpoint, upstream.status);
    // Never publish a gateway error page, cookie or redirect via JSON APIs.
    if (
      (upstream.status >= 300 && upstream.status < 400) ||
      !jsonType.test(upstream.headers.get("Content-Type") ?? "")
    ) {
      await upstream.body?.cancel();
      return failure(502, "bad_gateway");
    }
    const response = new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
    return withRetryAfter(upstream, response);
  } catch {
    console.warn("Taskly Learn API temporarily unavailable", endpoint, "no usable response");
    return failure(502, "bad_gateway");
  }
}

export default {
  async fetch(request: Request, env: Bindings): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.includes("%") || url.pathname.includes("//")) return failure(404, "not_found");
    const api = url.hostname.replace(/\.$/, "") === apiHost;
    if (!api && url.pathname === "/mcp/public-help") return learnMcp(request);
    if (
      api &&
      (request.method === "GET" || request.method === "HEAD") &&
      (url.pathname === "/.well-known/agent-skills/index.json" ||
        url.pathname === "/.well-known/agent-skills/taskly-learn-help/SKILL.md")
    ) {
      return Response.redirect(siteOrigin + url.pathname, 307);
    }
    const discovery = publicDiscovery(request, url, api);
    if (discovery) return discovery;
    if (!api && !url.pathname.startsWith("/api/")) return web(request, url, env);

    const admin = url.pathname === "/api/admin";
    const check = url.pathname === "/api/check";
    const learner = check || url.pathname === "/api/catalog";
    const overview = !api && url.pathname === overviewPath;
    const origin = request.headers.get("Origin");
    const cors = api && learner && origin === siteOrigin;
    if (origin !== null && !cors && (api || origin !== siteOrigin))
      return failure(403, "forbidden");
    if (url.search) return failure(404, "not_found");
    if (api && (url.pathname === "/" || url.pathname === "/healthz")) {
      if (request.method !== "GET") return methodNotAllowed("GET");
      if (url.pathname === "/healthz") return health();
      return Response.json(
        {
          service: "Taskly Learn API",
          endpoints: ["GET /healthz", "GET /api/catalog", "POST /api/check"],
        },
        { headers: { ...responseHeaders, Link: discoveryLink, Vary: "Accept" } },
      );
    }
    if (!learner && !admin && !overview) return failure(404, "not_found");
    const method = check ? "POST" : "GET";
    if (cors && request.method === "OPTIONS") return preflight(request, method);
    if (request.method !== method) return methodNotAllowed(method);
    if (check && origin !== siteOrigin) return failure(403, "forbidden");

    const response = await proxy(request, env, url.pathname, method);
    if (api && learner) response.headers.set("Vary", "Origin");
    if (cors) {
      response.headers.set("Access-Control-Allow-Origin", siteOrigin);
      response.headers.set("Access-Control-Allow-Credentials", "true");
      response.headers.set("Access-Control-Expose-Headers", "Retry-After");
    }
    return response;
  },
};
