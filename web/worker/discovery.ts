import { apiOrigin, siteOrigin } from "../src/lib/origins";

export const help = [
  {
    title: "科学技術英語",
    description: "授業に沿った英作文、構文・文法、技術英文の読解と和訳を練習できます。",
    terms: "english translation vocabulary 英単語 期末 英語",
  },
  {
    title: "制御工学IB",
    description: "Python、時間応答、ボード線図、ナイキストの安定判別、磁気浮上系を練習できます。",
    terms: "control engineering bode nyquist python 制御",
  },
  {
    title: "電磁気学ⅡB",
    description: "電流と抵抗、磁気力、磁場、電磁誘導、自己インダクタンスを図と解説で学べます。",
    terms: "electromagnetics ホール効果 ビオ・サヴァール アンペール 磁束 ファラデー レンツ",
  },
  {
    title: "電気回路ⅡB",
    description:
      "RL・RC・RLC回路の過渡応答と、ラプラス変換やフーリエ解析による回路の解き方を学べます。",
    terms:
      "electric circuits 電気回路IIB 電気回路2B 時定数 インパルス フーリエ級数 フーリエ変換 周波数応答",
  },
  {
    title: "応用数学ⅠB",
    description:
      "等高線や接平面から偏微分と極値を学び、二重積分の領域や積分順序、変数変換を練習できます。",
    terms:
      "applied mathematics 応用数学IB 応用数学1B 全微分 陰関数 包絡線 累次積分 極座標 ヤコビアン 体積",
  },
  {
    title: "物理学ⅠB",
    description: "エネルギーと角運動量の保存、重心と衝突、剛体のつり合いや転がりを図で学べます。",
    terms: "physics 物理学IB 物理学1B 力学 保存力 仕事 摩擦 中心力 質点系 慣性モーメント",
  },
  {
    title: "ログインと復習",
    description:
      "Taskly アカウントでログインすると受講できます。誤答は復習に追加され、同じアカウントで学習記録を共有できます。",
    terms: "login sign in review progress アカウント 記録",
  },
];

export const discoveryLink =
  '</.well-known/api-catalog>; rel="api-catalog", </.well-known/ai-catalog.json>; rel="ai-catalog"';
const docsURL = `${apiOrigin}/.well-known/openapi.json`;
const policies =
  "User-agent: *\nDisallow: /api/\nContent-Signal: search=no, ai-train=no, ai-input=yes\n";
const markdown = "text/markdown; charset=utf-8";
const json = "application/json; charset=utf-8";
const searchPath = "/.well-known/search";

const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Taskly Learn API",
    version: "1.0.0",
    description:
      "Public service discovery and availability. Activities, grading, and progress require an authenticated Learn browser session.",
  },
  servers: [{ url: apiOrigin }],
  paths: {
    "/": {
      get: {
        summary: "Describe the service",
        responses: { "200": { description: "Service overview" } },
      },
    },
    "/healthz": {
      get: {
        summary: "Check service availability",
        responses: { "200": { description: "Available" }, "503": { description: "Unavailable" } },
      },
    },
  },
};

function response(request: Request, body: string, type: string, extras?: Record<string, string>) {
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {
      "Content-Type": type,
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      ...extras,
    },
  });
}

export function publicDiscovery(request: Request, url: URL, api: boolean) {
  if (request.method !== "GET" && request.method !== "HEAD") return;
  const open = { "Access-Control-Allow-Origin": "*" };
  const path = url.pathname;
  if (api && path === "/robots.txt") {
    return response(
      request,
      `${policies}Sitemap: ${url.origin}/sitemap.xml\n`,
      "text/plain; charset=utf-8",
    );
  }
  if (path === "/sitemap.xml") {
    const page = api ? apiOrigin : `${siteOrigin}/login`;
    return response(
      request,
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${page}</loc></url></urlset>\n`,
      "application/xml",
    );
  }
  if (path === "/.well-known/agent-card.json") {
    return Response.redirect("https://taskly.iy0306.com/.well-known/agent-card.json", 307);
  }
  if (path === "/mcp/public-help/server-card" || path === "/.well-known/mcp/server-card.json") {
    const card = {
      $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
      name: "com.iy0306.taskly/learn-help",
      title: "Taskly Learn Help",
      version: "1.0.0",
      description: "Read public Taskly Learn course descriptions and sign-in guidance.",
      remotes: [{ type: "streamable-http", url: `${siteOrigin}/mcp/public-help` }],
    };
    return response(request, JSON.stringify(card), "application/mcp-server-card+json", open);
  }
  if (path === "/.well-known/api-catalog") {
    const linkset = [
      {
        anchor: apiOrigin,
        "service-doc": [{ href: `${siteOrigin}/login`, type: "text/html" }],
        "service-desc": [{ href: docsURL, type: "application/json" }],
        status: [{ href: `${apiOrigin}/healthz`, type: "application/json" }],
      },
    ];
    return response(request, JSON.stringify({ linkset }), "application/linkset+json", open);
  }
  if (path === "/.well-known/ai-catalog.json" || path === "/.well-known/ard.json") {
    const entries = [
      {
        identifier: "urn:air:learn.taskly.iy0306.com:public-help-mcp",
        type: "application/mcp-server-card+json",
        url: `${siteOrigin}/mcp/public-help/server-card`,
        displayName: "Taskly Learn Help MCP",
        representativeQueries: [
          "Which courses does Taskly Learn cover?",
          "How do I sign in to Learn?",
        ],
      },
      {
        identifier: "urn:air:learn.taskly.iy0306.com:learn-api",
        type: "application/vnd.oai.openapi+json",
        url: docsURL,
        displayName: "Taskly Learn API",
        representativeQueries: ["What is Taskly Learn?", "Is the Learn API available?"],
      },
    ];
    return response(
      request,
      JSON.stringify({ specVersion: "1.0", entries }),
      "application/ai-catalog+json",
      open,
    );
  }
  if (path === "/.well-known/openapi.json")
    return response(request, JSON.stringify(openapi), json, open);
  if (path === searchPath) {
    const query = (url.searchParams.get("q") ?? "").normalize("NFKC").trim().toLowerCase();
    if (query.length > 200) return new Response(null, { status: 400 });
    const words = query.split(/\s+/);
    const matches = help.filter(({ title, description, terms }) => {
      const text = `${title} ${description} ${terms}`.normalize("NFKC").toLowerCase();
      return words.every((word) => text.includes(word));
    });
    const results = matches.map(
      ({ title, description }) => `- [${title}](${siteOrigin}/login): ${description}`,
    );
    return response(
      request,
      [
        "# Search results",
        "",
        ...(results.length ? results : ["該当する公開案内はありません。"]),
        "",
      ].join("\n"),
      markdown,
      { "Accept-Query": "q" },
    );
  }
  const publicPage = api ? path === "/" : path === "/login" || path === "/login/";
  if (
    publicPage &&
    (request.headers.get("Accept") ?? "")
      .split(",")
      .some((value) => /^\s*text\/markdown\s*$/i.test(value))
  ) {
    const body = [
      "---",
      "agent:",
      `  endpoint: "${url.origin}${searchPath}?q={query}"`,
      "  method: GET",
      '  instructions: "Search public Taskly Learn course and login information."',
      `  documentation: "${siteOrigin}/login"`,
      "---",
      "",
      "# Taskly Learn",
      "",
      ...help.map(({ title, description }) => `- **${title}** — ${description}`),
      "",
      `[ログイン](${siteOrigin}/login)`,
      "",
    ].join("\n");
    return response(request, body, markdown, { Link: discoveryLink, Vary: "Accept" });
  }
}
