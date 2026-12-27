// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "./index";

const fetchMock = vi.fn<typeof fetch>();
const env = { LEARN_ORIGIN_TOKEN: "origin-test" };
const ip = "2001:db8::42";
const origin = "https://learn.taskly.iy0306.com";
const session = "__Secure-learn_session=test-value";
const answer = JSON.stringify({ questionId: "se-1-1", answer: "This is a graph." });

function request(
  path = "/api/check",
  body: string | null = answer,
  headers: Record<string, string> = {},
) {
  return new Request(origin + path, {
    method: path === "/api/catalog" ? "GET" : "POST",
    headers: {
      "CF-Connecting-IP": ip,
      Origin: origin,
      Cookie: session,
      "Content-Type": "application/json; charset=UTF-8",
      ...headers,
    },
    body: path === "/api/catalog" ? undefined : body,
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Worker API boundary", () => {
  it("forwards only the session, token and IP for the catalog", async () => {
    const data = { subjects: [] };
    fetchMock.mockResolvedValue(
      Response.json(data, {
        headers: { "Set-Cookie": "internal=secret", "Access-Control-Allow-Origin": "*" },
      }),
    );
    const response = await worker.fetch(
      request("/api/catalog", null, {
        "X-Learn-Token": "do-not-pass",
        Cookie: `bad=value; ${session}; __Host-learn_flow=unrelated`,
        "X-Forwarded-For": "198.51.100.32",
        Authorization: "test",
      }),
      env,
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.taskly.iy0306.com/learn/api/catalog");
    expect(init).toMatchObject({ method: "GET", redirect: "manual" });
    expect(init?.body).toBeUndefined();
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      "cf-connecting-ip": ip,
      "x-learn-token": env.LEARN_ORIGIN_TOKEN,
      cookie: session,
    });
    expect(await response.json()).toEqual(data);
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
  });

  it.each([answer, "x".repeat(8192)])(
    "passes bounded JSON and preserves API errors (%#)",
    async (body) => {
      fetchMock.mockResolvedValue(
        Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "60" } }),
      );
      const response = await worker.fetch(request("/api/check", body, { Origin: origin }), env);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.taskly.iy0306.com/learn/api/check");
      expect(init?.method).toBe("POST");
      expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
      expect(await new Response(init?.body).text()).toBe(body);
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("60");
      expect(await response.json()).toEqual({ error: "rate_limited" });
    },
  );

  it.each([
    [request("/api/admin"), 405],
    [request("/api/check?next=https://bad.example"), 404],
    [new Request(`${origin}/api/check`), 405],
    [request("/api/check", answer, { Origin: "https://bad.example" }), 403],
    [request("/api/check", answer, { "Content-Type": "text/plain" }), 415],
    [request("/api/check", null), 400],
    [request("/api/check", "x".repeat(8193)), 413],
    [request("/api/check", answer, { "Content-Length": "8193" }), 413],
    [new Request(`${origin}/api/catalog`), 401],
    [new Request(`${origin}/api/catalog`, { headers: { Cookie: session } }), 503],
  ] as const)("rejects unsafe requests before proxying (%#)", async (req, status) => {
    const result = await worker.fetch(req, env);
    expect(result.status).toBe(status);
    expect(result.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops invalid retry intervals and advertises the allowed method", async () => {
    fetchMock.mockResolvedValue(
      Response.json({}, { status: 429, headers: { "Retry-After": "invalid" } }),
    );
    const retry = await worker.fetch(request(), env);
    expect(retry.headers.has("Retry-After")).toBe(false);
    const wrongMethod = await worker.fetch(new Request(`${origin}/api/check`), env);
    expect(wrongMethod.headers.get("Allow")).toBe("POST");
  });

  it("bounds byte counts even across multiple chunks", async () => {
    const req = request();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(8191));
        controller.enqueue(new Uint8Array(2));
        controller.close();
      },
    });
    Object.defineProperty(req, "body", { value: stream });
    expect((await worker.fetch(req, env)).status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed if the body cannot be read or has no content type", async () => {
    const req = request();
    const reader = req.body?.getReader();
    expect((await worker.fetch(req, env)).status).toBe(400);
    reader?.releaseLock();
    req.headers.delete("Content-Type");
    expect((await worker.fetch(req, env)).status).toBe(415);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not expose an unconfigured origin", async () => {
    expect((await worker.fetch(request(), { LEARN_ORIGIN_TOKEN: "" })).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    new Response(null, { status: 500 }),
    Response.redirect("https://bad.example"),
    new Response("<html>gateway details</html>", { status: 503 }),
    Response.json({}, { status: 307, headers: { Location: "https://bad.example" } }),
    new Error("connection failure"),
  ])("never follows redirects or exposes gateway errors (%#)", async (result) => {
    if (result instanceof Error) fetchMock.mockRejectedValue(result);
    else fetchMock.mockResolvedValue(result);
    const response = await worker.fetch(request(), env);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "bad_gateway" });
    expect(response.headers.has("Location")).toBe(false);
  });
});

describe("API custom domain", () => {
  const host = "https://api.learn.taskly.iy0306.com";
  const learner = "https://learn.taskly.iy0306.com";
  const assets = vi.fn();
  const bindings = { ...env, ASSETS: { fetch: assets } };
  function call(path: string, method = "GET", headers: Record<string, string> = {}) {
    return worker.fetch(
      new Request(host + path, {
        method,
        headers: { "CF-Connecting-IP": ip, Cookie: session, ...headers },
        body: method === "POST" ? answer : undefined,
      }),
      bindings,
    );
  }

  it("lists only public API endpoints with noindex", async () => {
    const response = await call("/");
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(await response.json()).toEqual({
      service: "Taskly Learn API",
      endpoints: ["GET /healthz", "GET /api/catalog", "POST /api/check"],
    });
    expect(assets).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    "/admin",
    "/admin.txt",
    "/index.html",
    "/_next/static/foo.js",
    "/api/unknown",
    "/healthz?x=1",
  ])("does not serve assets or unknown routes on %s", async (path) => {
    expect((await call(path)).status).toBe(404);
    expect(assets).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports only health and omits origin identifiers and credentials", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ status: "ok", internal: 1 }, { headers: { "X-Learn-Revision": "private" } }),
    );
    const result = await call("/healthz", "GET", { Cookie: "session=1" });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ status: "ok" });
    expect(result.headers.has("X-Learn-Revision")).toBe(false);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.taskly.iy0306.com/learn/healthz");
    expect(init).toMatchObject({ method: "GET", redirect: "manual", cache: "no-store" });
    expect(init?.headers).toBeUndefined();
  });

  it.each([
    Response.redirect("https://example.test"),
    new Response(null),
    new Response("upstream error", { status: 503 }),
    new Error("connection refused"),
  ])("hides upstream health failure details (%#)", async (value) => {
    if (value instanceof Error) fetchMock.mockRejectedValue(value);
    else fetchMock.mockResolvedValue(value);
    const response = await call("/healthz");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
  });

  it.each([
    ["/api/catalog", "GET"],
    ["/api/check", "POST"],
  ])("allows only the learner origin for %s", async (path, method) => {
    fetchMock.mockResolvedValue(
      Response.json(
        {},
        {
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Credentials": "true",
          },
        },
      ),
    );
    const response = await call(path, method, {
      Origin: learner,
      "Content-Type": "application/json",
      Cookie: `test=ignored; ${session}`,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(learner);
    expect(response.headers.get("Vary")).toBe("Origin");
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(response.headers.has("Access-Control-Max-Age")).toBe(false);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(fetchMock.mock.calls[0][1]?.cache).toBe("no-store");
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get("Cookie")).toBe(session);
  });

  it("requires a valid session on every submission even after a successful preflight", async () => {
    const approval = await call("/api/check", "OPTIONS", {
      Origin: learner,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "Content-Type, X-Learn-Account",
      Cookie: "",
    });
    expect(approval.status).toBe(204);
    const headers = {
      Origin: learner,
      "Content-Type": "application/json",
      "X-Learn-Account": "42",
    };
    fetchMock.mockResolvedValueOnce(Response.json({ correct: true }));
    expect((await call("/api/check", "POST", headers)).status).toBe(200);
    const expired = await call("/api/check", "POST", { ...headers, Cookie: "" });
    expect(expired.status).toBe(401);
    expect(expired.headers.get("Cache-Control")).toBe("private, no-store");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("recovers a catalog read across a temporary gateway error", async () => {
    const data = { subjects: [] };
    fetchMock
      .mockResolvedValueOnce(new Response("gateway unavailable", { status: 502 }))
      .mockResolvedValueOnce(Response.json(data));
    const response = await call("/api/catalog", "GET", { Origin: learner, Cookie: session });
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(learner);
    expect(await response.json()).toEqual(data);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("still supports clients without an Origin header", async () => {
    fetchMock.mockResolvedValue(Response.json({ subjects: [] }));
    const response = await call("/api/catalog");
    expect(response.status).toBe(200);
    expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
  });

  it("allows the learner to read validation errors without accepting text bodies", async () => {
    const response = await call("/api/check", "POST", {
      Origin: learner,
      "Content-Type": "text/plain",
    });
    expect(response.status).toBe(415);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(learner);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["/api/catalog", "GET", undefined],
    ["/api/catalog", "GET", "content-type"],
    ["/api/check", "POST", "Content-Type"],
    ["/api/check", "POST", "content-type, X-Learn-Account"],
    ["/api/catalog", "GET", "X-Learn-Account"],
  ] as const)("allows a matching learner preflight %s (%#)", async (path, method, header) => {
    const result = await call(path, "OPTIONS", {
      Origin: learner,
      "Access-Control-Request-Method": method,
      ...(header ? { "Access-Control-Request-Headers": header } : {}),
    });
    expect(result.status).toBe(204);
    expect(result.headers.get("Access-Control-Max-Age")).toBe("600");
    expect(result.headers.get("Cache-Control")).toBe("private, no-store");
    expect(result.headers.get("Access-Control-Allow-Origin")).toBe(learner);
    expect(result.headers.get("Access-Control-Allow-Methods")).toBe(method);
    expect(result.headers.get("Access-Control-Allow-Headers")).toBe(
      "Content-Type, X-Learn-Account",
    );
    expect(result.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["/api/catalog", "POST", "content-type", learner],
    ["/api/catalog", "GET", "authorization", learner],
    ["/api/check", "GET", "content-type", learner],
    ["/api/check", "POST", "content-type, authorization", learner],
    ["/api/check", "POST", "content-type", "null"],
    ["/api/check", "POST", "content-type", `${learner}.invalid`],
    ["/api/check", "POST", undefined, learner],
    ["/api/admin", "GET", "content-type", learner],
    ["/healthz", "GET", "content-type", learner],
  ] as const)(
    "rejects disallowed preflight requests (%#)",
    async (path, method, header, origin) => {
      const result = await call(path, "OPTIONS", {
        Origin: origin,
        "Access-Control-Request-Method": method,
        ...(header ? { "Access-Control-Request-Headers": header } : {}),
      });
      expect(result.status).toBe(403);
      expect(result.headers.has("Access-Control-Allow-Origin")).toBe(false);
      expect(result.headers.has("Access-Control-Max-Age")).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["/", "POST", 405],
    ["/healthz", "HEAD", 405],
    ["/api/check", "GET", 405],
    ["/api/catalog", "OPTIONS", 405],
    ["/api/admin", "POST", 405],
  ] as const)(
    "rejects unauthorized or unsupported requests to %s (%#)",
    async (path, method, status) => {
      expect((await call(path, method)).status).toBe(status);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});
