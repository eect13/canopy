import assert from "node:assert/strict";
import test from "node:test";
import { compareNames, nextSortChoice, sortApps, sortDiskEntries, sortShelfItems } from "./sort.ts";
import type { AppShortcut, FsNode, ShelfItem } from "./types.ts";

test("compareNames uses natural numeric order and ignores case", () => {
  const names = ["File 10.txt", "file 2.txt", "File 1.txt", "Alpha.txt"];
  names.sort(compareNames);
  assert.deepEqual(names, ["Alpha.txt", "File 1.txt", "file 2.txt", "File 10.txt"]);
});

test("nextSortChoice flips direction on re-click and uses Explorer defaults", () => {
  assert.deepEqual(nextSortChoice("name", "asc", "name"), { sort: "name", sortDir: "desc" });
  assert.deepEqual(nextSortChoice("name", "desc", "name"), { sort: "name", sortDir: "asc" });
  assert.deepEqual(nextSortChoice("name", "asc", "size"), { sort: "size", sortDir: "desc" });
  assert.deepEqual(nextSortChoice("name", "asc", "modified"), { sort: "modified", sortDir: "desc" });
  assert.deepEqual(nextSortChoice("size", "desc", "size"), { sort: "size", sortDir: "asc" });
  assert.deepEqual(nextSortChoice("size", "desc", "custom"), { sort: "custom", sortDir: "asc" });
});

test("sortApps supports Name, Type, Size, Modified, Custom and Recycle Bin positioning", () => {
  const apps: AppShortcut[] = [
    { id: "1", name: "App 10", target: "C:\\Apps\\ten.exe", glyph: "sparkles", color: "lime" },
    { id: "2", name: "Recycle Bin", target: "shell:RecycleBinFolder", glyph: "sparkles", color: "slate" },
    { id: "3", name: "App 2", target: "C:\\Apps\\two.lnk", glyph: "sparkles", color: "sky" },
    { id: "4", name: "Notepad", target: "notepad.exe", glyph: "file", color: "amber" },
    { id: "5", name: "Docs", target: "https://example.com", glyph: "globe", color: "emerald" },
  ];
  const stats = {
    "c:/apps/ten.exe": { size: 500, mtime: 100, kind: "file" as const },
    "c:/apps/two.lnk": { size: 2000, mtime: 300, kind: "file" as const },
    "notepad.exe": { size: 100, mtime: 200, kind: "file" as const },
  };

  assert.deepEqual(sortApps(apps, "name", "asc", "first").map((a) => a.id), ["2", "3", "1", "5", "4"]);
  assert.deepEqual(sortApps(apps, "name", "asc", "last").map((a) => a.id), ["3", "1", "5", "4", "2"]);
  assert.deepEqual(sortApps(apps, "name", "asc", "normal").map((a) => a.id), ["3", "1", "5", "4", "2"]);
  assert.deepEqual(sortApps(apps, "name", "desc", "first").map((a) => a.id), ["2", "4", "5", "1", "3"]);
  assert.deepEqual(sortApps(apps, "type", "asc", "first").map((a) => a.id), ["2", "4", "1", "3", "5"]);
  assert.deepEqual(sortApps(apps, "size", "desc", "first", stats).map((a) => a.id), ["2", "3", "1", "4", "5"]);
  assert.deepEqual(sortApps(apps, "modified", "desc", "first", stats).map((a) => a.id), ["2", "3", "4", "1", "5"]);
  assert.deepEqual(sortApps(apps, "custom", "asc", "first", stats).map((a) => a.id), ["1", "2", "3", "4", "5"]);
});

test("sortDiskEntries keeps folders first, sorts folders by modified & desc, and honors custom order", () => {
  const entries = [
    { name: "Folder B", kind: "dir" as const, size: 0, mtime: 50 },
    { name: "Folder A", kind: "dir" as const, size: 0, mtime: 200 },
    { name: "Report 10.pdf", kind: "file" as const, size: 100, mtime: 10 },
    { name: "Report 2.txt", kind: "file" as const, size: 500, mtime: 300 },
    { name: "Image.png", kind: "file" as const, size: 250, mtime: 200 },
  ];

  assert.deepEqual(sortDiskEntries(entries, "name", "asc").map((e) => e.name), [
    "Folder A",
    "Folder B",
    "Image.png",
    "Report 2.txt",
    "Report 10.pdf",
  ]);
  assert.deepEqual(sortDiskEntries(entries, "name", "desc").map((e) => e.name), [
    "Folder B",
    "Folder A",
    "Report 10.pdf",
    "Report 2.txt",
    "Image.png",
  ]);
  assert.deepEqual(sortDiskEntries(entries, "modified", "desc").map((e) => e.name), [
    "Folder A",
    "Folder B",
    "Report 2.txt",
    "Image.png",
    "Report 10.pdf",
  ]);
  assert.deepEqual(sortDiskEntries(entries, "size", "desc").map((e) => e.name), [
    "Folder A",
    "Folder B",
    "Report 2.txt",
    "Image.png",
    "Report 10.pdf",
  ]);
  assert.deepEqual(sortDiskEntries(entries, "type", "asc").map((e) => e.name), [
    "Folder A",
    "Folder B",
    "Report 10.pdf",
    "Image.png",
    "Report 2.txt",
  ]);
  assert.deepEqual(
    sortDiskEntries(entries, "custom", "asc", ["Image.png", "Folder B", "Report 10.pdf"]).map((e) => e.name),
    ["Image.png", "Folder B", "Report 10.pdf", "Folder A", "Report 2.txt"],
  );
});

test("sortShelfItems uses real stats for diskPin items", () => {
  const nodes: FsNode[] = [];
  const items: ShelfItem[] = [
    { id: "n1", type: "note", body: "Remember" },
    { id: "d1", type: "diskPin", path: "C:\\Files\\small.txt", name: "small.txt", kind: "file" },
    { id: "d2", type: "diskPin", path: "C:\\Files\\big.pdf", name: "big.pdf", kind: "file" },
    { id: "d3", type: "diskPin", path: "C:\\Files\\Docs", name: "Docs", kind: "dir" },
  ];
  const stats = {
    "c:/files/small.txt": { size: 10, mtime: 500, kind: "file" as const },
    "c:/files/big.pdf": { size: 9000, mtime: 100, kind: "file" as const },
    "c:/files/docs": { size: 0, mtime: 200, kind: "dir" as const },
  };
  assert.deepEqual(sortShelfItems(items, nodes, "size", "desc", undefined, stats).map((i) => i.id), ["n1", "d3", "d2", "d1"]);
  assert.deepEqual(sortShelfItems(items, nodes, "modified", "desc", undefined, stats).map((i) => i.id), ["n1", "d3", "d1", "d2"]);
  assert.deepEqual(sortShelfItems(items, nodes, "type", "desc", undefined, stats).map((i) => i.id), ["d3", "d1", "d2", "n1"]);
});
