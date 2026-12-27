import { createRemoteJWKSet, jwtVerify } from "jose";
import type { InferEnv } from "cf/config";
import type config from "../cloudflare.config";

type Bindings = Partial<InferEnv<typeof config.worker>>;
let authority: { issuer: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;

// Cache only the public key set. Every request must present its own application JWT.
async function hasAccess(request: Request, env: Bindings) {
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  const domain = env.ACCESS_TEAM_DOMAIN?.trim()
    .replace(/^https:\/\//, "")
    .replace(/\/$/, "");
  const audience = env.ACCESS_AUD?.trim();
  const allowed = env.ACCESS_EMAIL?.trim().toLowerCase();
  if (
    !assertion ||
    !audience ||
    !allowed ||
    !domain ||
    !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(domain) ||
    !env.LEARN_ORIGIN_TOKEN?.trim() ||
    !env.LEARN_ADMIN_TOKEN ||
    !/^[!-~]{32,}$/.test(env.LEARN_ADMIN_TOKEN) ||
    env.LEARN_ADMIN_TOKEN === env.LEARN_ORIGIN_TOKEN
  )
    return false;

  const issuer = `https://${domain}`;
  if (authority?.issuer !== issuer) {
    authority = {
      issuer,
      keys: createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer), { timeoutDuration: 3000 }),
    };
  }
  try {
    const { payload } = await jwtVerify(assertion, authority.keys, {
      algorithms: ["RS256"],
      issuer,
      audience,
      requiredClaims: ["exp", "email", "type", "sub"],
    });
    return (
      payload.type === "app" &&
      typeof payload.sub === "string" &&
      payload.sub.length > 0 &&
      typeof payload.email === "string" &&
      payload.email.toLowerCase() === allowed
    );
  } catch {
    return false;
  }
}
const maxBytes = 8192;
const responseHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};
const jsonType = /^application\/json(?:\s*;\s*charset=utf-8)?$/i;

function failure(status: number, error: string) {
  return Response.json({ error }, { status, headers: responseHeaders });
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

export default {
  async fetch(request: Request, env: Bindings): Promise<Response> {
    const url = new URL(request.url);
    // The export only contains plain ASCII paths. Reject encoded and duplicate
    // separators before passing any URL to the independent static asset router.
    if (url.pathname.includes("%") || url.pathname.includes("//")) return failure(404, "not_found");
    const admin = url.pathname === "/api/admin";
    const restricted = admin || url.pathname.startsWith("/admin");
    if (restricted && !(await hasAccess(request, env))) return failure(403, "forbidden");
    if (!url.pathname.startsWith("/api/")) {
      if (!env.ASSETS) return failure(503, "unavailable");
      if (!restricted) return env.ASSETS.fetch(request);
      if (request.method !== "GET" && request.method !== "HEAD")
        return failure(405, "method_not_allowed");
      const file = await env.ASSETS.fetch(new Request(url, { method: request.method }));
      const response = new Response(file.body, file);
      response.headers.set("Cache-Control", "private, no-store");
      response.headers.set("X-Robots-Tag", responseHeaders["X-Robots-Tag"]);
      return response;
    }
    const check = url.pathname === "/api/check";
    if (url.search || (!check && !admin && url.pathname !== "/api/catalog")) {
      return failure(404, "not_found");
    }
    const method = check ? "POST" : "GET";
    if (request.method !== method) {
      const response = failure(405, "method_not_allowed");
      response.headers.set("Allow", method);
      return response;
    }
    const origin = request.headers.get("Origin");
    if (origin !== null && origin !== url.origin) return failure(403, "forbidden");

    const client = request.headers.get("CF-Connecting-IP");
    if (!client || !env.LEARN_ORIGIN_TOKEN) return failure(503, "unavailable");
    const headers = new Headers({
      "CF-Connecting-IP": client,
      "X-Learn-Token": env.LEARN_ORIGIN_TOKEN,
    });
    if (admin) headers.set("Authorization", `Bearer ${env.LEARN_ADMIN_TOKEN}`);
    let body: Uint8Array<ArrayBuffer> | undefined;
    if (check) {
      if (!jsonType.test(request.headers.get("Content-Type") ?? "")) {
        return failure(415, "invalid_input");
      }
      const bytes = await readBody(request).catch(() => new Uint8Array());
      if (!bytes) return failure(413, "invalid_input");
      if (!bytes.length) return failure(400, "invalid_input");
      body = bytes;
      headers.set("Content-Type", "application/json");
    }

    try {
      const endpoint = admin
        ? "https://api.taskly.iy0306.com/learn/api/admin"
        : check
          ? "https://api.taskly.iy0306.com/learn/api/check"
          : "https://api.taskly.iy0306.com/learn/api/catalog";
      const upstream = await fetch(endpoint, {
        method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(check ? 20_000 : 8_000),
      });
      // Forward only JSON from the API, never a gateway error page, cookie or redirect.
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
      const retry = upstream.headers.get("Retry-After");
      if (upstream.status === 429 && retry && /^[0-9]{1,4}$/.test(retry)) {
        response.headers.set("Retry-After", retry);
      }
      return response;
    } catch {
      return failure(502, "bad_gateway");
    }
  },
};
