import assert from "node:assert/strict";
import test from "node:test";
import { seedNodes, SEED_IDS } from "./seed.ts";
import { ensurePath, listDir, pathOf, uniqueName } from "./vfs.ts";

test("paths stay rooted at the workspace folder", () => {
  assert.equal(pathOf(seedNodes(), SEED_IDS.invoice), "Downloads/invoice_1042.pdf");
});

test("folders sort ahead of files", () => {
  const nodes = [
    ...seedNodes(),
    { id: "dir-old", parentId: SEED_IDS.downloads, name: "Old", kind: "dir" as const, size: 0, mtime: 1 },
  ];
  const listed = listDir(nodes, SEED_IDS.downloads, "name");
  assert.equal(listed[0]?.name, "Old");
  assert.equal(listed[0]?.kind, "dir");
});

test("custom order follows the saved list", () => {
  const listed = listDir(seedNodes(), SEED_IDS.downloads, "custom", [SEED_IDS.zip, SEED_IDS.shot]);
  assert.equal(listed[0]?.id, SEED_IDS.zip);
  assert.equal(listed[1]?.id, SEED_IDS.shot);
});
test("unique names keep the extension outside the counter", () => {
  assert.equal(uniqueName(seedNodes(), SEED_IDS.downloads, "vacation.png"), "vacation (2).png");
  assert.equal(uniqueName(seedNodes(), SEED_IDS.downloads, "fresh.pdf"), "fresh.pdf");
});

test("a typed path reuses folders and adds the missing ones", () => {
  const made = ensurePath(seedNodes(), ["Downloads", "Taxes"], 10, () => "dir-taxes");
  assert.equal(pathOf(made.nodes, made.id!), "Downloads/Taxes");
  assert.equal(made.nodes.filter((node) => node.name === "Downloads").length, 1);
});
