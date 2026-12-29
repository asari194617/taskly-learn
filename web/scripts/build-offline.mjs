import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { posix } from "node:path";
import { isSoundEffectPath } from "../src/lib/sound-effects.ts";

const revision = process.env.LEARN_WEB_REVISION ?? "";
const directory = new URL("../out/", import.meta.url);
const pages = ["/", "/review", "/records", "/practice", "/practice/result"];
const files = (await readdir(directory, { recursive: true })).sort();
const flight = files
  .filter((file) => {
    if (file.startsWith("__next.") && file.endsWith(".txt")) return true;
    if (file === "index.txt") return true;
    return pages.slice(1).some((page) => {
      const route = page.slice(1);
      return (
        file === `${route}.txt` ||
        (posix.dirname(file) === route && /^__next\..+\.txt$/.test(posix.basename(file)))
      );
    });
  })
  .map((file) => `/${file}`);
// The authenticated shell contains static route markup and Flight data only.
const shellFiles = await Promise.all(
  [...pages, ...flight].map(async (url) => {
    const file = url === "/" ? "index.html" : url.slice(1) + (pages.includes(url) ? ".html" : "");
    return [url, await readFile(new URL(file, directory), "utf8")];
  }),
);

const prefix = revision ? `/__learn/${revision}` : "";
const shellMarkup = shellFiles.map(([, body]) => body).join("\n");
const latinFont = /^_next\/static\/media\/nunito-latin-wght-normal\.[\w-]+\.woff2$/;
// Keep the scripts and styles for the five learning routes. Login, admin and
// dynamically imported monitoring tools do not run as part of the offline shell.
const staticAssets = files
  .filter((file) => {
    if (!file.startsWith("_next/static/")) return false;
    if (/\.(js|css)$/.test(file)) return shellMarkup.includes(`/${file}`);
    return latinFont.test(file) || /\.(svg|webp|png)$/.test(file);
  })
  .map((file) => `${prefix}/${file}`);
// Fontsource divides Japanese text into many Unicode ranges. Keep the remaining
// font files available on demand as their ranges are encountered.
const fonts = files
  .filter(
    (file) =>
      file.startsWith("_next/static/media/") && file.endsWith(".woff2") && !latinFont.test(file),
  )
  .map((file) => `${prefix}/${file}`);
const sounds = files.map((file) => `/${file}`).filter(isSoundEffectPath);
const assets = [...staticAssets, ...sounds];
const id =
  revision ||
  createHash("sha256")
    .update([...assets, ...fonts].join("\n"))
    .digest("hex")
    .slice(0, 16);

await writeFile(
  new URL("learn-offline-shell.json", directory),
  JSON.stringify({ id, files: Object.fromEntries(shellFiles) }),
);

const worker = await readFile(new URL("learn-offline-worker.js", import.meta.url), "utf8");
const config = JSON.stringify({ pages, flight, assets, fonts, revision, id });
await writeFile(new URL("learn-offline-sw.js", directory), `const config = ${config};\n${worker}`);
