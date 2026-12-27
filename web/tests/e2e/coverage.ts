import { glob, mkdir, readFile, writeFile } from "node:fs/promises";
import type { Profiler } from "node:inspector";
import { resolve } from "node:path";
import { encodedMap, FlattenMap } from "@jridgewell/trace-mapping";
import libCoverage from "istanbul-lib-coverage";
import v8toIstanbul from "v8-to-istanbul";

type Script = { file: string; functions: Profiler.FunctionCoverage[] };

function sourcePath(path: string) {
  if (path.includes("/node_modules/")) return undefined;
  return path.match(/(?:^|\/)(src\/.+\.[jt]sx?)$/)?.[1];
}

export default async function report() {
  const runs = new Map<string, Profiler.FunctionCoverage[][]>();
  for await (const raw of glob("test-results/**/v8.json")) {
    const scripts: Script[] = JSON.parse(await readFile(raw, "utf8"));
    for (const { file, functions } of scripts) {
      const samples = runs.get(file) ?? [];
      samples.push(functions);
      runs.set(file, samples);
    }
  }

  const coverage = libCoverage.createCoverageMap();
  // Walk all exported chunks. A lazy chunk that no test loaded must count as zero.
  for await (const chunk of glob("_next/static/**/*.js", { cwd: "out" })) {
    const path = resolve("out", chunk);
    const source = await readFile(path, "utf8");
    const url = source.match(/\/\/# sourceMappingURL=([\w.-]+\.map)/)?.[1];
    if (!url) continue;
    // Turbopack emits indexed source maps, while v8-to-istanbul expects flat ones.
    const map = FlattenMap(await readFile(resolve(path, "..", url), "utf8"));
    if (!map.sources.some((name) => name && sourcePath(name))) continue;
    const sourceMap = { sourcemap: encodedMap(map) };
    for (const sample of runs.get(chunk) ?? [null]) {
      const converter = v8toIstanbul(path, 0, { source, originalSource: "", sourceMap });
      await converter.load();
      if (sample) converter.applyCoverage(sample);
      for (const [name, data] of Object.entries(converter.toIstanbul())) {
        const file = sourcePath(name);
        if (!file) continue;
        const result = libCoverage.createFileCoverage({ ...data, path: file });
        if (!sample) result.resetHits();
        coverage.addFileCoverage(result);
      }
    }
  }

  const files = coverage.files();
  for await (const component of glob([
    "src/components/**/*.tsx",
    "src/app/**/_components/**/*.tsx",
  ])) {
    if (!component.endsWith(".stories.tsx") && !files.includes(component)) {
      throw Error(
        `Missing E2E source map for ${component}. Rebuild with COVERAGE=1 npm run build.`,
      );
    }
  }
  const total = coverage.getCoverageSummary();
  const summary = Object.fromEntries(
    files.map((name) => [name, coverage.fileCoverageFor(name).toSummary()]),
  );
  await mkdir("coverage/e2e", { recursive: true });
  await writeFile(
    "coverage/e2e/coverage-summary.json",
    JSON.stringify({ total, ...summary }, null, 2),
  );
  console.log(
    `Chromium E2E browser source coverage: ${total.lines.pct}% (${total.lines.covered}/${total.lines.total} lines)`,
  );
  if (!total.lines.total || total.lines.pct < 80)
    throw Error("E2E line coverage must be at least 80%");
}
