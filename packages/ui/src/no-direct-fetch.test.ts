import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The tests run from dist-test, so the sources are one folder up in src.
const srcDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

/** Every UI source file except the tests and the API client itself. */
function screenFiles(): string[] {
  return readdirSync(srcDir)
    .filter((name) => /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") && name !== "client.ts")
    .map((name) => join(srcDir, name));
}

test("the API client is the only file that makes HTTP calls", () => {
  const client = readFileSync(join(srcDir, "client.ts"), "utf8");
  assert.match(client, /authorization/, "sanity check: the client attaches the token");

  for (const file of screenFiles()) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /\bfetch\s*\(/, `${file} calls fetch directly`);
    assert.doesNotMatch(source, /XMLHttpRequest/, `${file} uses XMLHttpRequest directly`);
  }
});

test("every screen file is checked", () => {
  const names = screenFiles().map((file) => file.split("/").pop());
  assert.ok(names.includes("HistoryChart.tsx"));
  assert.ok(names.includes("DrillDown.tsx"));
  assert.ok(names.includes("TokenForm.tsx"));
});
