import { test } from "node:test";
import assert from "node:assert";
import { scanTarget } from "../src/scanner.mjs";
import { buildReport, renderMarkdown } from "../src/report.mjs";

test("scanner finds seeded debt", () => {
  const issues = scanTarget("sample-service");
  assert.ok(issues.length >= 8, `expected >=8, got ${issues.length}`);
  assert.ok(issues.some((i) => i.rule === "javascript:S3504"));
  assert.ok(issues.some((i) => i.rule === "javascript:S106"));
  assert.ok(issues.some((i) => i.rule === "javascript:S1481"));
});

test("report is honest about failures", () => {
  const state = { startedAt: new Date().toISOString(), passes: 1, baseline: 3,
    done: { a: { rule: "r1", file: "f.js", line: 1, how: "fixed" } },
    failed: { b: { rule: "r2", file: "g.js", line: 2, why: "needs Tirion" } } };
  const md = renderMarkdown(buildReport(state, "runs/nonexistent.jsonl"));
  assert.match(md, /Needs your eyes/);
  assert.match(md, /needs Tirion/);
});
