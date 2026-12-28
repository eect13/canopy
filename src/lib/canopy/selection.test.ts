import assert from "node:assert/strict";
import test from "node:test";
import { moveGridSelection, toggleSelect } from "./selection.ts";

test("toggleSelect handles plain, Ctrl toggle, and Shift range selection", () => {
  const ordered = ["a", "b", "c", "d", "e"];
  assert.deepEqual(toggleSelect([], null, "b", ordered, { ctrl: false, shift: false }), {
    selected: ["b"],
    anchor: "b",
  });
  assert.deepEqual(toggleSelect(["b"], "b", "d", ordered, { ctrl: true, shift: false }), {
    selected: ["b", "d"],
    anchor: "d",
  });
  assert.deepEqual(toggleSelect(["b", "d"], "d", "b", ordered, { ctrl: true, shift: false }), {
    selected: ["d"],
    anchor: "b",
  });
  assert.deepEqual(toggleSelect(["b"], "b", "d", ordered, { ctrl: false, shift: true }), {
    selected: ["b", "c", "d"],
    anchor: "b",
  });
  assert.deepEqual(toggleSelect(["d"], "d", "b", ordered, { ctrl: false, shift: true }), {
    selected: ["b", "c", "d"],
    anchor: "d",
  });
});

test("moveGridSelection moves within grid rows and clamps cleanly", () => {
  const ordered = ["0", "1", "2", "3", "4", "5", "6"];
  assert.equal(moveGridSelection(ordered, null, "ArrowRight", 3), "0");
  assert.equal(moveGridSelection(ordered, "0", "ArrowRight", 3), "1");
  assert.equal(moveGridSelection(ordered, "1", "ArrowDown", 3), "4");
  assert.equal(moveGridSelection(ordered, "5", "ArrowDown", 3), "6");
  assert.equal(moveGridSelection(ordered, "4", "ArrowUp", 3), "1");
  assert.equal(moveGridSelection(ordered, "0", "ArrowLeft", 3), "0");
  assert.equal(moveGridSelection(ordered, "2", "Home", 3), "0");
  assert.equal(moveGridSelection(ordered, "2", "End", 3), "6");
  assert.equal(moveGridSelection([], null, "ArrowRight", 3), null);
});
