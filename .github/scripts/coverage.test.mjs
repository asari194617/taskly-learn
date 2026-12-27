import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { collect, goStatements, passes, storyChecks } from "./coverage.mjs";

test("percentages require real counts and do not round up", () => {
  for (const [covered, total] of [
    [79999, 100000],
    [0, 0],
    [2, 1],
    [Infinity, 1],
    ["8", 10],
    [0.8, 1],
  ]) {
    assert.equal(passes({ covered, total }), false);
  }
  assert.equal(passes({ covered: 4, total: 5 }), true);
  assert.equal(passes({ covered: 1, total: 1 }), true);
});

test("Go integration blocks are measured once across packages", () => {
  const block = "a.go:1.1,1.8 4 ";
  assert.deepEqual(goStatements(`mode: atomic\n${block}0\n${block}1\na.go:5.1,5.2 1 0\n`), {
    covered: 4,
    total: 5,
  });
  assert.throws(() => goStatements("mode: count\nnot a profile"));
  assert.throws(() => goStatements(`mode: count\n${block}1\na.go:1.1,1.8 1 0`));
  assert.throws(() => goStatements("no mode"));
});

const index = {
  entries: {
    docs: { type: "docs" },
    a: { type: "story", id: "a" },
    b: { type: "story", id: "b" },
  },
};
const axe = {
  type: "a11y",
  status: "passed",
  result: { testEngine: { name: "axe-core" }, violations: [] },
};
const story = (storyId, colorScheme, reports = [axe]) => ({
  status: "passed",
  meta: { storyId, colorScheme, reports },
});
const light = [story("a", "light"), story("b", "light")];
const dark = [story("a", "dark"), story("b", "dark")];
const report = (...assertionResults) => ({ testResults: [{ assertionResults }] });

test("every story needs a passing test in each browser color scheme", () => {
  const missing = report(...light, ...light, story("a"), story("foreign", "dark"));
  const half = { covered: 2, total: 4 };
  assert.deepEqual(storyChecks(index, missing), { stories: half, a11y: half });
  const skipped = report(...dark, light[0], { ...light[1], status: "skipped" });
  assert.deepEqual(storyChecks(index, skipped).stories, { covered: 3, total: 4 });
});

test("only an axe check on a passing test in the same scheme counts", () => {
  const violation = { ...axe, result: { ...axe.result, violations: [{}] } };
  for (const bad of [[], [violation], [{ ...axe, status: "failed" }]]) {
    const skipped = { ...dark[1], status: "skipped" };
    const stats = storyChecks(index, report(...light, dark[0], skipped, story("b", "dark", bad)));
    assert.deepEqual(stats.stories, { covered: 4, total: 4 });
    assert.deepEqual(stats.a11y, { covered: 3, total: 4 });
  }
});

test("all suites are mandatory and individually gated", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "coverage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (name, data) =>
    writeFileSync(join(dir, name), typeof data === "string" ? data : JSON.stringify(data));
  assert.equal(collect(dir).errors.length, 7);
  for (const name of ["go-unit", "go-integration"])
    write(`${name}.out`, "mode: set\nf.go:1.1,2.1 1 1\n");
  for (const group of ["unit", "integration", "storybook", "e2e"]) {
    mkdirSync(join(dir, group));
    const count = { covered: 8, total: 10 };
    write(`${group}/coverage-summary.json`, {
      total: { lines: count, branches: count, statements: count, functions: count },
    });
  }
  write("stories-index.json", index);
  write("stories.json", report(...light, ...dark));
  assert.deepEqual(collect(dir).errors, []);
  write("stories.json", report(...dark));
  assert.deepEqual(collect(dir).errors, ["catalog stories below 100%", "catalog a11y below 100%"]);
  write("e2e/coverage-summary.json", { total: { lines: { covered: 79, total: 100 } } });
  write("stories.json", report(...light, dark[0], story("b", "dark", [])));
  assert.deepEqual(collect(dir).errors, ["e2e lines below 80%", "catalog a11y below 100%"]);
});
