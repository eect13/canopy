import assert from "node:assert/strict";
import test from "node:test";
import { formatBytes, formatDay, iconClass } from "./format.ts";

test("formatBytes formats bytes, kilobytes, megabytes, and gigabytes", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(1.5 * 1024 * 1024), "1.5 MB");
  assert.equal(formatBytes(25 * 1024 * 1024), "25 MB");
  assert.equal(formatBytes(2.5 * 1024 * 1024 * 1024), "2.5 GB");
});

test("formatDay produces a readable date string", () => {
  const formatted = formatDay(1_760_000_000);
  assert.ok(formatted.includes("2025"));
});

test("iconClass maps icon sizes to Tailwind classes", () => {
  assert.equal(iconClass("small"), "size-4");
  assert.equal(iconClass("medium"), "size-8");
  assert.equal(iconClass("large"), "size-12");
});
