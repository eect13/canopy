import assert from "node:assert/strict";
import test from "node:test";
import { insertId, newPlace, orderedShelfItems, separate, snap, sortPatch } from "./layout.ts";
import { seedNodes, SEED_IDS } from "./seed.ts";
import type { Place } from "./types.ts";

test("snap rounds to grid when enabled and clamps at zero", () => {
  assert.equal(snap(25, true), 32);
  assert.equal(snap(23, true), 16);
  assert.equal(snap(21, true, 8), 24);
  assert.equal(snap(35, true, 24), 24);
  assert.equal(snap(37, true, 24), 48);
  assert.equal(snap(-40, true), 0);
  assert.equal(snap(25.4, false), 25);
  assert.equal(snap(Number.NaN, true), 0);
});

test("separate avoids overlapping existing panels", () => {
  const placed = separate(24, 24, 300, 200, [{ x: 24, y: 24, w: 300, h: 200 }]);
  assert.ok(placed.x > 324);
});

test("insertId moves an item before the target id", () => {
  assert.deepEqual(insertId(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(insertId(["a", "b", "c"], "b", "b"), ["a", "b", "c"]);
});

test("orderedShelfItems keeps notes first and sorts virtual and disk pins together", () => {
  const place: Place = {
    ...newPlace("shelf", 0, "display-1"),
    sort: "name",
    items: [
      { id: "dpin-1", type: "diskPin", path: "C:\\a\\zebra.txt", name: "zebra.txt", kind: "file" },
      { id: "note-1", type: "note", body: "Remember" },
      { id: "pin-1", type: "pin", nodeId: SEED_IDS.brief },
      { id: "dpin-2", type: "diskPin", path: "C:\\a\\alpha.txt", name: "alpha.txt", kind: "file" },
    ],
  };
  const ordered = orderedShelfItems(place, seedNodes());
  assert.equal(ordered[0]?.id, "note-1");
  assert.deepEqual(
    ordered.slice(1).map((item) => item.id),
    ["dpin-2", "pin-1", "dpin-1"],
  );
  const custom = sortPatch(place, seedNodes(), "custom");
  assert.equal(custom.sort, "custom");
  assert.equal(custom.order?.shelf?.[0], "note-1");
});
