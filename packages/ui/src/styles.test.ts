import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The compiled tests run from dist-test, so the stylesheet is read from the source folder.
const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");

test("the theme defines colours as tokens on :root", () => {
  assert.match(css, /:root\s*\{[^}]*--bg:/);
  assert.match(css, /:root\s*\{[^}]*--accent:/);
});

test("the theme has a dark mode that follows the system, and a manual override", () => {
  assert.match(css, /@media \(prefers-color-scheme: dark\)/);
  assert.match(css, /:root:not\(\[data-theme="light"\]\)/);
  assert.match(css, /:root\[data-theme="dark"\]/);
});

test("the page keeps a readable width and a side gutter", () => {
  assert.match(css, /\.shell\s*\{[^}]*max-width:\s*1100px/);
  assert.match(css, /\.shell\s*\{[^}]*padding:[^;]*16px/);
});
