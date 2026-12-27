// @vitest-environment node
import { SignJWT, generateKeyPair, exportJWK, type JWTPayload } from "jose";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import worker from "./index";

const issuer = "https://test-team.cloudflareaccess.com";
const assets = vi.fn(async (_request: Request) => new Response("asset"));
const bindings = {
  ACCESS_TEAM_DOMAIN: issuer,
  ACCESS_EMAIL: "operator@example.test",
  ACCESS_AUD: "test-app",
  LEARN_ADMIN_TOKEN: "a".repeat(32),
  LEARN_ORIGIN_TOKEN: "b".repeat(32),
  ASSETS: { fetch: assets },
};
const keys = await generateKeyPair("RS256");
const jwk = await exportJWK(keys.publicKey);
const backend = vi.fn<typeof fetch>();

function token(overrides: JWTPayload = {}, key = keys.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    iss: issuer,
    aud: [bindings.ACCESS_AUD],
    exp: now + 3600,
    iat: now,
    type: "app",
    email: "Operator@EXAMPLE.test",
    sub: "test-identity",
    ...overrides,
  })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .sign(key);
}

function open(path: string, assertion = "", method = "GET") {
  return new Request(`https://example.test${path}`, {
    method,
    headers: {
      "CF-Access-Jwt-Assertion": assertion,
      "CF-Access-Authenticated-User-Email": bindings.ACCESS_EMAIL,
      "CF-Connecting-IP": "192.0.2.1",
      Cookie: "untrusted=1",
      Authorization: "Bearer untrusted",
    },
  });
}

beforeEach(() => {
  assets.mockClear();
  backend.mockReset();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === `${issuer}/cdn-cgi/access/certs`) {
      expect(init.redirect).toBe("manual");
      return Response.json({ keys: [{ ...jwk, kid: "test-key", alg: "RS256" }] });
    }
    return backend(url, init);
  });
});

afterEach(() => vi.unstubAllGlobals());

it.each([
  "/admin",
  "/admin/",
  "/admin.html",
  "/admin.txt",
  "/admin/__next._tree.txt",
  "/admin/index.html",
  "/admin?tab=api",
  "/api/admin",
])("guards %s even if other identity headers are present", async (path) => {
  const response = await worker.fetch(open(path), bindings);
  expect(response.status).toBe(403);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(assets).not.toHaveBeenCalled();
  expect(backend).not.toHaveBeenCalled();
});

it.each(["/%61dmin", "//admin", "/a%64min.html", "/api/admin/"])(
  "rejects noncanonical paths (%s)",
  async (path) => {
    expect((await worker.fetch(open(path), bindings)).status).toBe(404);
    expect(assets).not.toHaveBeenCalled();
    expect(backend).not.toHaveBeenCalled();
  },
);

it.each([
  "LEARN_ADMIN_TOKEN",
  "LEARN_ORIGIN_TOKEN",
  "ACCESS_TEAM_DOMAIN",
  "ACCESS_EMAIL",
  "ACCESS_AUD",
])("requires a non-empty %s without blocking public assets", async (key) => {
  const missing = { ...bindings, [key]: "" };
  expect((await worker.fetch(open("/admin", await token()), missing)).status).toBe(403);
  expect((await worker.fetch(open("/"), missing)).status).toBe(200);
  expect(assets).toHaveBeenCalledOnce();
});

it.each([
  { LEARN_ADMIN_TOKEN: bindings.LEARN_ORIGIN_TOKEN },
  { LEARN_ADMIN_TOKEN: "a".repeat(31) },
  { ACCESS_TEAM_DOMAIN: "http://test-team.cloudflareaccess.com" },
  { ACCESS_TEAM_DOMAIN: "test-team.cloudflareaccess.com.invalid" },
  { ACCESS_TEAM_DOMAIN: "test-team.cloudflareaccess.com/other" },
  { ACCESS_TEAM_DOMAIN: "other-team.cloudflareaccess.com" },
])("denies invalid settings or unreachable public keys (%#)", async (overrides) => {
  backend.mockRejectedValue(new Error("unavailable"));
  expect(
    (await worker.fetch(open("/admin", await token()), { ...bindings, ...overrides })).status,
  ).toBe(403);
  expect(assets).not.toHaveBeenCalled();
});

it.each([
  { email: "other@example.test" },
  { email: undefined },
  { email: ["operator@example.test"] },
  { aud: ["other"] },
  { iss: "https://other-team.cloudflareaccess.com" },
  { type: "org" },
  { sub: "" },
  { exp: 0 },
  { exp: undefined },
  { nbf: 4_000_000_000 },
])("rejects invalid signed claims (%#)", async (overrides) => {
  const jwt = await token(overrides);
  expect((await worker.fetch(open("/api/admin", jwt), bindings)).status).toBe(403);
  expect(backend).not.toHaveBeenCalled();
});

it("rejects malformed and independently signed credentials", async () => {
  const other = await generateKeyPair("RS256");
  for (const invalid of ["malformed", await token({}, other.privateKey)]) {
    expect((await worker.fetch(open("/api/admin", invalid), bindings)).status).toBe(403);
  }
  expect(backend).not.toHaveBeenCalled();
});

it("serves verified admin pages without caching JWT-bearing requests", async () => {
  const jwt = await token();
  const response = await worker.fetch(open("/admin", jwt), {
    ...bindings,
    ACCESS_TEAM_DOMAIN: "test-team.cloudflareaccess.com",
  });
  expect(await response.text()).toBe("asset");
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
  expect(assets.mock.calls[0][0].headers.has("CF-Access-Jwt-Assertion")).toBe(false);
  expect((await worker.fetch(open("/admin", jwt, "HEAD"), bindings)).status).toBe(200);
  expect((await worker.fetch(open("/admin", jwt, "POST"), bindings)).status).toBe(405);
  expect((await worker.fetch(open("/"), {})).status).toBe(503);
  expect(backend).not.toHaveBeenCalled();
});

it("restricts the private origin token to a verified admin GET", async () => {
  backend.mockResolvedValue(Response.json({ subjects: [] }));
  const jwt = await token();
  expect((await worker.fetch(open("/api/admin", jwt, "POST"), bindings)).status).toBe(405);
  expect((await worker.fetch(open("/api/admin?test", jwt), bindings)).status).toBe(404);
  const result = await worker.fetch(open("/api/admin", jwt), bindings);
  expect(result.status).toBe(200);
  expect(backend).toHaveBeenCalledOnce();
  const [url, init] = backend.mock.calls[0];
  expect(url).toBe("https://api.taskly.iy0306.com/learn/api/admin");
  expect(init?.method).toBe("GET");
  expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
    "cf-connecting-ip": "192.0.2.1",
    "x-learn-token": bindings.LEARN_ORIGIN_TOKEN,
    authorization: `Bearer ${bindings.LEARN_ADMIN_TOKEN}`,
  });
  await worker.fetch(open("/api/catalog", jwt), bindings);
  expect(new Headers(backend.mock.calls[1][1]?.headers).has("Authorization")).toBe(false);
});

it("requires a JWT even on the dedicated API host and never grants admin CORS", async () => {
  const url = "https://api.learn.taskly.iy0306.com/api/admin";
  const req = new Request(url, open("/api/admin", await token()));
  backend.mockResolvedValue(
    Response.json({ subjects: [] }, { headers: { "Access-Control-Allow-Origin": "*" } }),
  );
  const response = await worker.fetch(req, bindings);
  expect(response.status).toBe(200);
  expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
  req.headers.set("Origin", "https://learn.taskly.iy0306.com");
  expect((await worker.fetch(req, bindings)).status).toBe(403);
  expect((await worker.fetch(new Request(url), bindings)).status).toBe(403);
  expect(backend).toHaveBeenCalledOnce();
});
