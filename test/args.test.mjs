import { test } from "node:test";
import assert from "node:assert";
import { parseArgs } from "../src/args.mjs";

test("parseArgs handles normal pairs", () => {
  const argv = ["--target", "foo", "--passes", "10", "--interval-ms", "5000"];
  const res = parseArgs(argv);
  assert.deepStrictEqual(res, {
    target: "foo",
    passes: "10",
    "interval-ms": "5000",
  });
});

test("parseArgs handles empty argv", () => {
  const res = parseArgs([]);
  assert.deepStrictEqual(res, {});
});

test("parseArgs ignores a flag with no value", () => {
  const argv = ["--flag-without-value", "--target", "bar"];
  const res = parseArgs(argv);
  assert.deepStrictEqual(res, {
    target: "bar",
  });
});
