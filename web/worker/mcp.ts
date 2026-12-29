import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { siteOrigin } from "../src/lib/origins";
import { help } from "./discovery";

const learnMcpName = "com.iy0306.taskly/learn-help";

const mcp = createMcpHandler(
  () => {
    const server = new McpServer({ name: learnMcpName, version: "1.0.0" });
    server.registerTool(
      "list_public_learn_guides",
      {
        description: "List public Taskly Learn course descriptions and sign-in help.",
        annotations: { readOnlyHint: true },
      },
      async () => ({
        content: [
          {
            type: "text",
            text: [
              "# Taskly Learn",
              ...help.map(({ title, description }) => `- **${title}** — ${description}`),
              `\n[ログイン](${siteOrigin}/login)`,
            ].join("\n"),
          },
        ],
      }),
    );
    return server;
  },
  { maxRequestBodySize: 8192 },
);

export function learnMcp(request: Request) {
  const requestOrigin = request.headers.get("Origin");
  if (requestOrigin && requestOrigin !== siteOrigin) return new Response(null, { status: 403 });
  return mcp.fetch(request);
}
