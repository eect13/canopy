import assert from "node:assert/strict";
import test from "node:test";
import { isDiskPath, joinDisk, parentDiskPath } from "./paths.ts";

test("disk paths are windows, unc, or absolute", () => {
  assert.equal(isDiskPath("C:\\Users\\Me\\Desktop"), true);
  assert.equal(isDiskPath("\\\\server\\share"), true);
  assert.equal(isDiskPath("/home/me"), true);
  assert.equal(isDiskPath("Downloads/Taxes"), false);
});

test("parent stops at a drive root", () => {
  assert.equal(parentDiskPath("C:\\Users\\Me"), "C:\\Users");
  assert.equal(parentDiskPath("C:\\Users"), "C:\\");
  assert.equal(parentDiskPath("C:\\"), null);
  assert.equal(joinDisk("C:\\Users", "Desktop"), "C:\\Users\\Desktop");
});
