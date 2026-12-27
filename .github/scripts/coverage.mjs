import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Compare counts, not rounded percentages (79.999% must fail).
export function passes({ covered, total }, minimum = 80) {
  return (
    Number.isSafeInteger(covered) &&
    Number.isSafeInteger(total) &&
    total > 0 &&
    total <= 1e9 &&
    covered >= 0 &&
    covered <= total &&
    covered * 100 >= minimum * total
  );
}

export function goStatements(profile) {
  const [mode, ...lines] = profile.trim().split("\n");
  if (!/^mode: (set|count|atomic)$/.test(mode)) throw Error("Invalid Go coverage mode");
  // -coverpkg may emit the same block for each package participating in a test.
  const blocks = new Map();
  for (const line of lines) {
    const match = /^(.+:\d+\.\d+,\d+\.\d+) (\d+) (\d+)$/.exec(line);
    if (!match) throw Error("Invalid Go coverage block");
    const [, key, size, times] = match;
    const previous = blocks.get(key);
    if (previous && previous.total !== Number(size)) throw Error("Inconsistent block size");
    blocks.set(key, { total: Number(size), hit: Number(times) > 0 || previous?.hit });
  }
  let covered = 0;
  let total = 0;
  for (const block of blocks.values()) {
    total += block.total;
    if (block.hit) covered += block.total;
  }
  return { covered, total };
}

export function storyChecks(index, report) {
  const expected = Object.values(index.entries)
    .filter((entry) => entry.type === "story")
    .flatMap(({ id }) => [`light:${id}`, `dark:${id}`]);
  const passed = new Set();
  const checked = new Set();
  for (const suite of report.testResults) {
    for (const test of suite.assertionResults) {
      if (test.status !== "passed") continue;
      const { storyId, colorScheme, reports } = test.meta ?? {};
      if (!["light", "dark"].includes(colorScheme) || typeof storyId !== "string") continue;
      const key = `${colorScheme}:${storyId}`;
      passed.add(key);
      if (
        reports?.some(
          (r) =>
            r.type === "a11y" &&
            r.status === "passed" &&
            r.result?.testEngine?.name === "axe-core" &&
            r.result.violations?.length === 0,
        )
      )
        checked.add(key);
    }
  }
  const count = (set) => ({
    covered: expected.filter((key) => set.has(key)).length,
    total: expected.length,
  });
  return { stories: count(passed), a11y: count(checked) };
}

export function collect(root) {
  const read = (file) => readFileSync(join(root, file), "utf8");
  const json = (file) => JSON.parse(read(file));
  const result = {};
  const errors = [];
  function measure(group, produce, minimum = 80) {
    try {
      const metrics = produce();
      result[group] = {};
      for (const [metric, { covered, total }] of Object.entries(metrics)) {
        if (!passes({ covered, total }, 0)) throw Error("Invalid or missing counts");
        result[group][metric] = { covered, total };
        if (!passes({ covered, total }, minimum)) {
          errors.push(`${group} ${metric} below ${minimum}%`);
        }
      }
    } catch (err) {
      errors.push(`${group} missing or invalid coverage: ${err.message}`);
    }
  }
  for (const group of ["go-unit", "go-integration"]) {
    measure(group, () => ({ statements: goStatements(read(`${group}.out`)) }));
  }
  for (const group of ["unit", "integration", "storybook", "e2e"]) {
    measure(group, () => {
      const { lines, branches, functions, statements } = json(
        `${group}/coverage-summary.json`,
      ).total;
      return group === "e2e" ? { lines } : { lines, statements, functions, branches };
    });
  }
  measure("catalog", () => storyChecks(json("stories-index.json"), json("stories.json")), 100);
  return { result, errors };
}

if (import.meta.main) {
  const { result, errors } = collect(process.argv[2]);
  writeFileSync(process.argv[3], JSON.stringify(result));
  for (const [group, metrics] of Object.entries(result)) {
    for (const [name, { covered, total }] of Object.entries(metrics)) {
      console.log(group, name, `${covered}/${total}`, `${((100 * covered) / total).toFixed(2)}%`);
    }
  }
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
}
