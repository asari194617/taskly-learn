// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "./index";

const fetchMock = vi.fn<typeof fetch>();
const env = { LEARN_ORIGIN_TOKEN: "origin-test" };
const ip = "2001:db8::42";
const origin = "https://learn.example.test";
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
  it("forwards just the verified token and IP for the catalog", async () => {
    const data = { subjects: [] };
    fetchMock.mockResolvedValue(
      Response.json(data, {
        headers: { "Set-Cookie": "internal=secret", "Access-Control-Allow-Origin": "*" },
      }),
    );
    const response = await worker.fetch(
      request("/api/catalog", null, {
        "X-Learn-Token": "do-not-pass",
        Cookie: "bad=value",
        "X-Forwarded-For": "198.51.100.32",
        Authorization: "test",
      }),
      env,
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.taskly.iy0306.com/learn/api/catalog");
    expect(init).toMatchObject({ method: "GET", redirect: "manual", body: undefined });
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      "cf-connecting-ip": ip,
      "x-learn-token": env.LEARN_ORIGIN_TOKEN,
    });
    expect(await response.json()).toEqual(data);
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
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
    [request("/api/admin"), 403],
    [request("/api/check?next=https://bad.example"), 404],
    [new Request(`${origin}/api/check`), 405],
    [request("/api/check", answer, { Origin: "https://bad.example" }), 403],
    [request("/api/check", answer, { "Content-Type": "text/plain" }), 415],
    [request("/api/check", null), 400],
    [request("/api/check", "x".repeat(8193)), 413],
    [request("/api/check", answer, { "Content-Length": "8193" }), 413],
    [new Request(`${origin}/api/catalog`), 503],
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
