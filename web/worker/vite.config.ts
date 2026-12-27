import { existsSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// The frontend is already exported by Next. Never ship an API-only build by mistake.
if (!existsSync("out/index.html") || !existsSync("out/_headers")) {
  throw new Error("Run npm run build before packaging Workers Assets");
}

export default defineConfig({
  publicDir: "out",
  define: {
    "process.env.LEARN_WEB_REVISION": JSON.stringify(process.env.LEARN_WEB_REVISION ?? ""),
  },
  plugins: [cloudflare()],
  build: { outDir: ".cloudflare/dist" },
});
