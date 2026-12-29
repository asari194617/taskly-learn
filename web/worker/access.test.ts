// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiOrigin, siteOrigin } from "../src/lib/origins";
import worker from "./index";

const assets = vi.fn(
  async (_request: Request) => new Response("asset", { headers: { "Cache-Control": "public" } }),
);
const bindings = { LEARN_ORIGIN_TOKEN: "test-only", ASSETS: { fetch: assets } };
const backend = vi.fn<typeof fetch>();
const session = "__Secure-learn_session=session-123";
const flow = "__Host-learn_flow=state-456";
const ip = "192.0.2.1";
const service = "https://api.taskly.iy0306.com/learn";

function open(
  path: string,
  method = "GET",
  headers: Record<string, string> = {},
  host = siteOrigin,
) {
  return new Request(host + path, { method, headers: { "CF-Connecting-IP": ip, ...headers } });
}

beforeEach(() => {
  assets.mockClear();
  backend.mockReset();
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"] });
  vi.stubGlobal("fetch", backend);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  "/",
  "/index.html",
  "/records",
  "/review",
  "/index.txt",
  "/__next._tree.txt",
  "/admin",
  "/admin/",
  "/admin.html",
  "/admin.txt",
  "/admin/__next._tree.txt",
  "/admin/index.html",
  "/admin?tab=api",
])("redirects signed-out visitors at %s before touching assets", async (path) => {
  const response = await worker.fetch(
    open(path, "GET", {
      Cookie: "other=ignored",
      Authorization: "Bearer ignored",
      "Cf-Access-Jwt-Assertion": "obsolete",
    }),
    bindings,
  );
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe(
    path.startsWith("/admin") ? "/login?returnTo=admin" : "/login",
  );
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.has("Link")).toBe(false);
  expect(assets).not.toHaveBeenCalled();
  expect(backend).not.toHaveBeenCalled();
});

it.each([
  "/login",
  "/login/",
  "/login.html",
  "/login?error=auth",
  "/login.txt",
  "/login/__next._tree.txt",
  "/robots.txt",
  "/agent-help.js",
  "/icon.svg",
  "/favicon.ico",
  "/social-preview.png",
  "/_next/static/chunks/foo.js",
  "/_next/static/media/test.woff2",
])("serves only necessary public assets without cookies at %s", async (path) => {
  const response = await worker.fetch(open(path, "GET", { Cookie: session }), bindings);
  expect(await response.text()).toBe("asset");
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
  expect(assets.mock.calls[0][0].headers.has("Cookie")).toBe(false);
  expect(backend).not.toHaveBeenCalled();
});

it.each(["/%61dmin", "//admin", "/a%64min.html", "/api/admin/", "/auth/session", "/auth/unknown"])(
  "rejects unknown API routes and aliases (%s)",
  async (path) => {
    expect((await worker.fetch(open(path), bindings)).status).toBe(404);
    expect(assets).not.toHaveBeenCalled();
    expect(backend).not.toHaveBeenCalled();
  },
);

it.each([
  ["/", "GET", "text/html; charset=utf-8", true],
  ["/records", "GET", "text/html; charset=utf-8", true],
  ["/review", "GET", "text/html; charset=utf-8", true],
  ["/practice", "GET", "text/html; charset=utf-8", false],
  ["/records", "HEAD", "text/html; charset=utf-8", false],
  ["/review.txt", "GET", "text/plain; charset=utf-8", false],
] as const)(
  "preloads the overview only for overview HTML (%s %s)",
  async (path, method, type, preload) => {
    backend.mockResolvedValue(Response.json({ admin: false }));
    assets.mockResolvedValueOnce(new Response(null, { headers: { "Content-Type": type } }));
    const response = await worker.fetch(open(path, method, { Cookie: session }), bindings);
    expect(response.status).toBe(200);
    expect(response.headers.get("Link")).toBe(
      preload ? "</api/overview>; rel=preload; as=fetch; crossorigin=use-credentials" : null,
    );
  },
);

it.each([
  ["/", false, 200, null],
  ["/admin", true, 200, null],
  ["/admin.txt", false, 303, "/login?error=forbidden"],
] as const)(
  "validates sessions with Go before serving %s",
  async (path, admin, status, location) => {
    backend.mockResolvedValue(Response.json({ admin }));
    const response = await worker.fetch(
      open(path, "GET", { Cookie: `other=x; ${session}; ${flow}` }),
      bindings,
    );
    expect(response.status).toBe(status);
    expect(response.headers.get("Location")).toBe(location);
    expect(assets).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
    const [url, init] = backend.mock.calls[0];
    expect(url).toBe(`${service}/auth/session`);
    expect(init).toMatchObject({ method: "GET", redirect: "manual", cache: "no-store" });
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      "cf-connecting-ip": ip,
      "x-learn-token": "test-only",
      cookie: session,
    });
  },
);

it.each([
  Response.json({}, { status: 503 }),
  Response.json({ admin: 1 }),
  Response.json(null),
  new Response("not JSON"),
  new Response(null),
  new Error("network"),
])("does not serve private pages on an invalid session response (%#)", async (value) => {
  if (value instanceof Error) backend.mockRejectedValue(value);
  else backend.mockResolvedValue(value);
  const pending = worker.fetch(open("/", "GET", { Cookie: session }), bindings);
  await vi.runAllTimersAsync();
  expect((await pending).status).toBe(503);
  expect(assets).not.toHaveBeenCalled();
});

it("serves the protected practice page when session validation recovers", async () => {
  backend
    .mockResolvedValueOnce(Response.json({ error: "auth_unavailable" }, { status: 503 }))
    .mockRejectedValueOnce(new Error("connection reset"))
    .mockResolvedValueOnce(Response.json({ admin: false }));
  const pending = worker.fetch(open("/practice", "GET", { Cookie: session }), bindings);
  await vi.advanceTimersByTimeAsync(300);
  expect(backend).toHaveBeenCalledTimes(2);
  expect(assets).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  const response = await pending;
  expect(response.status).toBe(200);
  expect(backend).toHaveBeenCalledTimes(3);
  expect(assets).toHaveBeenCalledTimes(1);
});

it("returns a retry page for a document when the session check remains unavailable", async () => {
  backend.mockImplementation(async () => Response.json({}, { status: 503 }));
  const headers = { Cookie: session, Accept: "text/html" };
  const pending = worker.fetch(open("/practice?unit=english", "GET", headers), bindings);
  await vi.runAllTimersAsync();
  const response = await pending;
  expect(response.status).toBe(503);
  expect(response.headers.get("Content-Type")).toContain("text/html");
  expect(response.headers.get("Retry-After")).toBe("2");
  const html = await response.text();
  expect(html).toContain('<a href="">このページをもう一度開く</a>');
  const nonce = response.headers.get("Content-Security-Policy")?.match(/'nonce-([\w-]+)'/)?.[1];
  expect(nonce).toBeDefined();
  expect(html).toContain(`<script nonce="${nonce}">`);
  expect(backend).toHaveBeenCalledTimes(4);
  expect(assets).not.toHaveBeenCalled();
});

it("keeps a failed flight response machine-readable and requires a valid session", async () => {
  backend.mockRejectedValue(new Error("connection reset"));
  const pending = worker.fetch(
    open("/practice.txt", "GET", { Cookie: session, Accept: "text/html", RSC: "1" }),
    bindings,
  );
  await vi.runAllTimersAsync();
  const response = await pending;
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "unavailable" });
  expect(backend).toHaveBeenCalledTimes(4);
  expect(assets).not.toHaveBeenCalled();
});

it("retries a transient assets error while leaving public pages independent of session checks", async () => {
  assets
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 502 }));
  const pending = worker.fetch(open("/login", "GET", { Accept: "text/html" }), bindings);
  await vi.runAllTimersAsync();
  const response = await pending;
  expect(response.status).toBe(200);
  expect(assets).toHaveBeenCalledTimes(3);
  expect(backend).not.toHaveBeenCalled();
});

it("keeps navigation pinned when that revision's assets are temporarily unavailable", async () => {
  const revision = "c".repeat(40);
  assets
    .mockRejectedValueOnce(new Error("assets"))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  const pending = worker.fetch(
    open("/login.txt", "GET", { RSC: "1", "X-Deployment-Id": revision }),
    bindings,
  );
  await vi.runAllTimersAsync();
  const response = await pending;
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "unavailable" });
  expect(assets.mock.calls.map(([request]) => new URL(request.url).pathname)).toEqual(
    Array(4).fill(`/__learn/${revision}/login.txt`),
  );
});

it("redirects revoked sessions, blocks unavailable assets and refuses writes", async () => {
  backend.mockResolvedValue(Response.json({}, { status: 401 }));
  const req = open("/admin", "HEAD", { Cookie: session });
  expect((await worker.fetch(req, bindings)).headers.get("Location")).toBe("/login?returnTo=admin");
  expect(backend).toHaveBeenCalledTimes(1);
  expect((await worker.fetch(req, {})).status).toBe(503);
  expect((await worker.fetch(open("/login"), {})).status).toBe(503);
  expect((await worker.fetch(open("/admin", "POST"), bindings)).status).toBe(405);
});

const secure = "Path=/; Secure; HttpOnly; SameSite=Lax";
const sessionSet = `${session}; Domain=learn.taskly.iy0306.com; Max-Age=3600; ${secure}`;
const flowSet = `${flow}; ${secure}`;
const flowClear = `__Host-learn_flow=; Max-Age=0; Expires=Wed, 08 Jul 2026 10:10:10 GMT; ${secure}`;
const authorize = "https://taskly-auth-api.iy0306.com/oauth/authorize?client_id=taskly-learn";

it.each([
  ["/auth/start", "GET"],
  ["/auth/callback", "GET"],
  ["/auth/logout", "POST"],
  ["/practice", "GET"],
  ["/admin", "GET"],
])("preserves a rate limit at %s without forwarding auth data", async (path, method) => {
  backend.mockResolvedValue(
    new Response("private diagnostics", {
      status: 429,
      headers: { "Retry-After": "60", "Set-Cookie": sessionSet, Location: "/login" },
    }),
  );
  const req = open(path, method, { Cookie: session, Origin: siteOrigin });
  const response = await worker.fetch(req, bindings);
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("60");
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.has("Set-Cookie")).toBe(false);
  expect(response.headers.has("Location")).toBe(false);
  expect(await response.json()).toEqual({ error: "rate_limited" });
  expect(assets).not.toHaveBeenCalled();
});

it.each(["/practice", "/auth/callback?code=fixture"])(
  "shows a safe retry page for a limited document at %s",
  async (path) => {
    backend.mockResolvedValue(
      new Response("private", { status: 429, headers: { "Retry-After": "60" } }),
    );
    const response = await worker.fetch(
      open(path, "GET", { Cookie: session, Accept: "text/html" }),
      bindings,
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    const body = await response.text();
    expect(body).toContain("アクセスが集中しています");
    expect(body).toContain(path.startsWith("/auth/") ? 'href="/"' : 'href=""');
    expect(body).not.toMatch(/private|fixture/);
    expect(backend).toHaveBeenCalledOnce();
  },
);

it.each([null, "10000", "1.5", "-1", "42, 60", "Wed, 08 Jul 2026 10:10:10 GMT"])(
  "omits missing or invalid retry delays on a limited session check (%#)",
  async (retry) => {
    const headers = new Headers();
    if (retry !== null) headers.set("Retry-After", retry);
    backend.mockResolvedValue(new Response(null, { status: 429, headers }));
    const response = await worker.fetch(open("/", "GET", { Cookie: session }), bindings);
    expect(response.status).toBe(429);
    expect(response.headers.has("Retry-After")).toBe(false);
    expect(assets).not.toHaveBeenCalled();
  },
);

function upstream(status: number, location: string | null, ...cookies: string[]) {
  const headers = new Headers();
  if (location) headers.set("Location", location);
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  backend.mockResolvedValue(new Response(null, { status, headers }));
}

it.each([
  "/auth/start",
  "/auth/start?returnTo=admin",
  "/auth/start?restart=1",
  "/auth/start?restart=1&returnTo=admin",
])("uses the fixed OAuth service for %s", async (path) => {
  upstream(303, authorize, flowSet);
  const result = await worker.fetch(open(path), bindings);
  expect(result.status).toBe(303);
  expect(result.headers.get("Location")).toBe(authorize);
  expect(result.headers.getSetCookie()).toEqual([flowSet]);
  const [url, init] = backend.mock.calls[0];
  expect(url).toBe(service + path);
  expect(init).toMatchObject({ method: "GET", redirect: "manual", cache: "no-store" });
  expect(new Headers(init?.headers).has("Cookie")).toBe(false);
  expect(result.headers.get("Referrer-Policy")).toBe("no-referrer");
});

it.each(["/", "/admin", "/login?error=auth"])(
  "returns only Learn cookies on callback to %s",
  async (destination) => {
    const path = "/auth/callback?state=one&code=two&iss=https%3A%2F%2Fissuer.example";
    upstream(
      302,
      destination,
      flowClear,
      sessionSet,
      "foreign=x; Secure",
      `${flowSet}; Domain=learn.taskly.iy0306.com`,
      `${session}; Domain=example.test; ${secure}`,
      `${flow}; Path=/`,
    );
    const result = await worker.fetch(
      open(path, "GET", { Cookie: `${flow}; other=x; ${session}`, Authorization: "ignored" }),
      bindings,
    );
    expect(result.status).toBe(302);
    expect(result.headers.get("Location")).toBe(destination);
    expect(result.headers.getSetCookie()).toEqual([flowClear, sessionSet]);
    const [url, init] = backend.mock.calls[0];
    expect(url).toBe(service + path);
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      "cf-connecting-ip": ip,
      "x-learn-token": "test-only",
      cookie: `${session}; ${flow}`,
    });
  },
);

it.each([
  ["/auth/start", "POST", 405],
  ["/auth/start?returnTo=https://bad.example", "GET", 400],
  ["/auth/start?restart=1&restart=1", "GET", 400],
  ["/auth/logout", "GET", 405],
  ["/auth/logout?returnTo=admin", "POST", 400],
] as const)("blocks unsupported auth operations (%#)", async (path, method, status) => {
  expect((await worker.fetch(open(path, method, { Origin: siteOrigin }), bindings)).status).toBe(
    status,
  );
  expect(backend).not.toHaveBeenCalled();
});

it.each([
  null,
  "https://bad.example/",
  "//bad.example/",
  "/admin?redirect=bad",
  "https://taskly-auth-api.iy0306.com.evil/oauth/authorize?x",
  `${authorize}#fragment`,
])("rejects unexpected OAuth redirects (%#)", async (location) => {
  upstream(303, location, sessionSet);
  const response = await worker.fetch(open("/auth/start"), bindings);
  expect(response.status).toBe(502);
  expect(response.headers.has("Location")).toBe(false);
  expect(response.headers.has("Set-Cookie")).toBe(false);
});

it("does not expose unexpected or failed authorization responses", async () => {
  const req = open("/auth/callback?error=access_denied");
  upstream(303, authorize);
  expect((await worker.fetch(req, bindings)).status).toBe(502);
  upstream(307, "/");
  expect((await worker.fetch(req, bindings)).status).toBe(502);
  backend.mockRejectedValue(new Error("network"));
  expect((await worker.fetch(req, bindings)).status).toBe(502);
  expect((await worker.fetch(req, {})).status).toBe(503);
});

it.each([204, 303])(
  "accepts same-origin logout (%i) and forwards cookie deletions",
  async (status) => {
    const clear = `__Secure-learn_session=; Domain=.learn.taskly.iy0306.com; Max-Age=0; ${secure}`;
    upstream(status, status === 303 ? "/login" : null, clear, flowClear);
    const req = open("/auth/logout", "POST", { Cookie: session, Origin: siteOrigin });
    const response = await worker.fetch(req, bindings);
    expect(response.status).toBe(status);
    expect(response.headers.getSetCookie()).toEqual([clear, flowClear]);
    const [url, init] = backend.mock.calls[0];
    expect(url).toBe(`${service}/auth/logout`);
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Origin")).toBe(siteOrigin);
  },
);

it.each([siteOrigin, apiOrigin])("requires a cookie for private APIs on %s", async (host) => {
  for (const path of ["/api/catalog", "/api/admin", "/api/check"]) {
    for (const invalid of [
      "other=x",
      flow,
      `${session}; ${session}`,
      "__Secure-learn_session=bad value",
    ]) {
      const req = open(
        path,
        path === "/api/check" ? "POST" : "GET",
        { Cookie: invalid, ...(path !== "/api/admin" ? { Origin: siteOrigin } : {}) },
        host,
      );
      const response = await worker.fetch(req, bindings);
      expect(response.status).toBe(401);
      expect(response.headers.has("Access-Control-Allow-Credentials")).toBe(
        host === apiOrigin && path !== "/api/admin",
      );
    }
  }
  expect(backend).not.toHaveBeenCalled();
});

it("proxies the overview privately from the learner site only", async () => {
  const path = "/api/overview";
  expect((await worker.fetch(open(path), bindings)).status).toBe(401);
  expect(
    (await worker.fetch(open(path, "GET", { Cookie: session }, apiOrigin), bindings)).status,
  ).toBe(404);
  expect(
    (
      await worker.fetch(
        open(path, "GET", { Cookie: session, Origin: "https://other.example" }),
        bindings,
      )
    ).status,
  ).toBe(403);
  expect(backend).not.toHaveBeenCalled();

  const data = { subjects: [] };
  backend.mockResolvedValue(Response.json(data));
  const response = await worker.fetch(open(path, "GET", { Cookie: session }), bindings);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
  expect(await response.json()).toEqual(data);
  expect(backend).toHaveBeenCalledTimes(1);
  expect(backend.mock.calls[0][0]).toBe(service + path);
  expect(new Headers(backend.mock.calls[0][1]?.headers).get("Cookie")).toBe(session);
});

it.each([siteOrigin, apiOrigin])(
  "delegates admin authorization without a bearer token on %s",
  async (host) => {
    backend.mockResolvedValue(Response.json({ error: "forbidden" }, { status: 403 }));
    const req = open(
      "/api/admin",
      "GET",
      { Cookie: session, Authorization: "Bearer ignored" },
      host,
    );
    const response = await worker.fetch(req, bindings);
    expect(response.status).toBe(403);
    expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
    const [url, init] = backend.mock.calls[0];
    expect(url).toBe(`${service}/api/admin`);
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      "cf-connecting-ip": ip,
      "x-learn-token": "test-only",
      cookie: session,
    });
  },
);

it.each(["/auth/start", "/auth/callback", "/auth/logout", "/login"])(
  "restricts web route %s to the app host",
  async (path) => {
    expect((await worker.fetch(open(path, "GET", {}, apiOrigin), bindings)).status).toBe(404);
    expect(backend).not.toHaveBeenCalled();
    expect(assets).not.toHaveBeenCalled();
  },
);

it.each(["/auth/logout", "/api/check"])("requires the learner origin for %s", async (path) => {
  for (const headers of [{}, { Origin: "null" }, { Origin: apiOrigin }] as Record<
    string,
    string
  >[]) {
    expect((await worker.fetch(open(path, "POST", headers), bindings)).status).toBe(403);
  }
  expect(backend).not.toHaveBeenCalled();
});

it("forwards the active account and origin to Go for grading", async () => {
  backend.mockResolvedValue(Response.json({ correct: true }));
  const response = await worker.fetch(
    new Request(`${apiOrigin}/api/check`, {
      method: "POST",
      body: "{}",
      headers: {
        Origin: siteOrigin,
        "Content-Type": "application/json",
        "CF-Connecting-IP": ip,
        "X-Learn-Account": "99",
        Cookie: `${session}; ${flow}`,
      },
    }),
    bindings,
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
  const headers = new Headers(backend.mock.calls[0][1]?.headers);
  expect(headers.get("X-Learn-Account")).toBe("99");
  expect(headers.get("Origin")).toBe(siteOrigin);
  expect(headers.get("Cookie")).toBe(session);
});

it("does not serve legacy lesson images", async () => {
  const response = await worker.fetch(open("/lesson-media/figure.webp"), bindings);
  expect(response.status).toBe(404);
  expect(backend).not.toHaveBeenCalled();
  expect(assets).not.toHaveBeenCalled();
});

it("serves the bundled sound effects as immutable assets without a session", async () => {
  const response = await worker.fetch(open("/learn-sounds/start-v1.mp3"), bindings);
  expect(await response.text()).toBe("asset");
  expect(response.headers.get("Cache-Control")).toContain("immutable");
  expect(backend).not.toHaveBeenCalled();
  expect((await worker.fetch(open("/learn-sounds/other.mp3"), bindings)).status).toBe(303);
});

it("serves immutable assets from a retained deployment without a session", async () => {
  const revision = "a".repeat(40);
  const path = `/__learn/${revision}/_next/static/chunks/lesson.js`;
  const response = await worker.fetch(open(path), bindings);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toContain("immutable");
  expect(new URL(assets.mock.calls[0][0].url).pathname).toBe(path);
  expect(backend).not.toHaveBeenCalled();
});

it.each(["/practice.txt", "/practice/__next._tree.txt"])(
  "identifies the retained deployment that served %s after checking the session",
  async (path) => {
    const revision = "b".repeat(40);
    backend.mockResolvedValue(Response.json({ admin: false }));
    const headers = { RSC: "1", "X-Deployment-Id": revision };
    const versioned = `/__learn/${revision}${path}`;
    const denied = await worker.fetch(open(path, "GET", headers), bindings);
    expect(denied.status).toBe(303);
    const direct = await worker.fetch(open(versioned), bindings);
    expect(direct.status).toBe(404);
    expect(assets).not.toHaveBeenCalled();
    const response = await worker.fetch(
      open(path, "GET", { ...headers, Cookie: session }),
      bindings,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Nextjs-Deployment-Id")).toBe(revision);
    expect(new URL(assets.mock.calls[0][0].url).pathname).toBe(versioned);
  },
);

it("does not label fallback flight data with an unavailable deployment's ID", async () => {
  const revision = "b".repeat(40);
  assets.mockResolvedValueOnce(new Response(null, { status: 404 }));
  const response = await worker.fetch(
    open("/login.txt", "GET", { RSC: "1", "X-Deployment-Id": revision }),
    bindings,
  );
  expect(response.status).toBe(200);
  expect(response.headers.has("X-Nextjs-Deployment-Id")).toBe(false);
  expect(assets.mock.calls.map(([request]) => new URL(request.url).pathname)).toEqual([
    `/__learn/${revision}/login.txt`,
    "/login.txt",
  ]);
});

it("exposes only public descriptions through the Learn help MCP", async () => {
  const card = await worker.fetch(open("/mcp/public-help/server-card"), bindings);
  expect(card.headers.get("Content-Type")).toBe("application/mcp-server-card+json");
  const response = await worker.fetch(
    new Request(open("/mcp/public-help"), {
      method: "POST",
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-11-25",
        Cookie: session,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_public_learn_guides" },
      }),
    }),
    bindings,
  );
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("科学技術英語");
  expect(backend).not.toHaveBeenCalled();
  expect(assets).not.toHaveBeenCalled();
});
