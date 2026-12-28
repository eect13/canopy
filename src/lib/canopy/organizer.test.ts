import assert from "node:assert/strict";
import test from "node:test";
import { applyFolderStructure, applyMoves, archiveMoves, chosenMoves, destParts, duplicateMoves, previewDisk, previewOrganizer, reportText, ruleMatches, undoMoves, virtualDuplicates, virtualLarge } from "./organizer.ts";
import { seedNodes, seedOrganizer, SEED_IDS } from "./seed.ts";
import type { FsNode, Rule } from "./types.ts";
import { nodeById, pathOf } from "./vfs.ts";

const NOW = 1_760_000_000 + 86_400;

test("quick rules file images, documents, and archives, and leave the rest", () => {
  const result = previewOrganizer(seedNodes(), seedOrganizer(), NOW);
  const names = result.moves.map((move) => move.name).sort();
  assert.deepEqual(names, ["archive.zip", "draft-a.txt", "draft-b.txt", "invoice_1042.pdf", "notes.txt", "vacation.png"]);
  assert.equal(result.excluded, 1);
  const shot = result.moves.find((move) => move.name === "vacation.png");
  assert.ok(shot?.toPath.includes("/Images/"));
  assert.equal(result.moves.some((move) => move.name === "setup.exe"), false);
  assert.equal(result.moves.some((move) => move.name === "clip.mp4"), false);
});

test("a rule with no condition matches nothing", () => {
  const rule: Rule = {
    id: "empty",
    name: "Empty",
    enabled: true,
    exts: [],
    contains: "",
    regex: "",
    minMb: 0,
    olderDays: 0,
    dest: "{watch}/Sorted",
  };
  const file = seedNodes().find((node) => node.id === SEED_IDS.notes)!;
  assert.equal(ruleMatches(rule, file, NOW), false);
});

test("bad regex does not throw and does not match", () => {
  const rule: Rule = {
    id: "bad",
    name: "Bad",
    enabled: true,
    exts: [],
    contains: "",
    regex: "(",
    minMb: 0,
    olderDays: 0,
    dest: "{watch}/X",
  };
  const file = seedNodes().find((node) => node.id === SEED_IDS.notes)!;
  assert.equal(ruleMatches(rule, file, NOW), false);
});

test("size and age filters skip small or recent files", () => {
  const file = seedNodes().find((node) => node.id === SEED_IDS.zip)!;
  const base: Rule = {
    id: "zip",
    name: "Big archives",
    enabled: true,
    exts: ["zip"],
    contains: "",
    regex: "",
    minMb: 10,
    olderDays: 0,
    dest: "{watch}/Archives",
  };
  assert.equal(ruleMatches(base, file, NOW), false);
  assert.equal(ruleMatches({ ...base, minMb: 1 }, file, NOW), true);
  assert.equal(ruleMatches({ ...base, minMb: 0, olderDays: 30 }, file, NOW), false);
  assert.equal(ruleMatches({ ...base, minMb: 0, olderDays: 1 }, file, NOW), true);
});

test("files younger than two seconds are left alone", () => {
  const nodes = seedNodes().map((node) => (node.id === SEED_IDS.shot ? { ...node, mtime: NOW - 1 } : node));
  const result = previewOrganizer(nodes, seedOrganizer(), NOW);
  assert.equal(result.moves.some((move) => move.fileId === SEED_IDS.shot), false);
  assert.ok(result.fresh >= 1);
});

test("first matching rule wins", () => {
  const organizer = seedOrganizer();
  organizer.rules = [
    {
      id: "invoice",
      name: "Invoices",
      enabled: true,
      exts: ["pdf"],
      contains: "",
      regex: "invoice_\\d+",
      minMb: 0,
      olderDays: 0,
      dest: "{watch}/Finance/{year}",
    },
    ...organizer.rules,
  ];
  const result = previewOrganizer(seedNodes(), organizer, NOW);
  const invoice = result.moves.find((move) => move.name === "invoice_1042.pdf");
  assert.equal(invoice?.rule, "Invoices");
  assert.match(invoice?.toPath ?? "", /Finance\/\d{4}\/invoice_1042\.pdf/);
});

test("apply creates folders and undo puts the original name back", () => {
  const preview = previewOrganizer(seedNodes(), seedOrganizer(), NOW);
  let seq = 0;
  const applied = applyMoves(seedNodes(), preview.moves, NOW, () => `made-${seq++}`);
  assert.equal(nodeById(applied.nodes, SEED_IDS.shot)?.parentId === SEED_IDS.downloads, false);
  assert.match(pathOf(applied.nodes, SEED_IDS.shot), /^Downloads\/Images\//);
  const restored = undoMoves(applied.nodes, applied.done);
  assert.equal(nodeById(restored, SEED_IDS.shot)?.parentId, SEED_IDS.downloads);
  assert.equal(nodeById(restored, SEED_IDS.shot)?.name, "vacation.png");
});

test("a second file with the same name gets a numeric suffix", () => {
  const nodes = seedNodes();
  const extra: FsNode = {
    id: "file-shot-2",
    parentId: SEED_IDS.downloads,
    name: "vacation.png",
    kind: "file",
    size: 10,
    mtime: 1_760_000_000,
  };
  const preview = previewOrganizer([...nodes, extra], seedOrganizer(), NOW);
  let seq = 0;
  const applied = applyMoves([...nodes, extra], preview.moves, NOW, () => `made-${seq++}`);
  const names = applied.nodes
    .filter((node) => node.name.startsWith("vacation"))
    .map((node) => node.name)
    .sort();
  assert.deepEqual(names, ["vacation (2).png", "vacation.png"]);
});

test("already sorted files are not moved again", () => {
  const preview = previewOrganizer(seedNodes(), seedOrganizer(), NOW);
  let seq = 0;
  const applied = applyMoves(seedNodes(), preview.moves, NOW, () => `made-${seq++}`);
  const again = previewOrganizer(applied.nodes, seedOrganizer(), NOW);
  assert.equal(again.moves.length, 0);
});

test("date tokens use the file time, not the clock", () => {
  const file = nodeById(seedNodes(), SEED_IDS.shot)!;
  const watch = nodeById(seedNodes(), SEED_IDS.downloads)!;
  const parts = destParts("{watch}/Images/{year}-{month}", file, watch, "Downloads");
  assert.deepEqual(parts[0], "Images");
  assert.match(parts[1] ?? "", /^\d{4}-\d{2}$/);
});

test("copy leaves the original and undo removes only the copy", () => {
  const organizer = seedOrganizer();
  organizer.rules = organizer.rules.map((rule) => (rule.name === "Documents" ? { ...rule, action: "copy" as const } : rule));
  const preview = previewOrganizer(seedNodes(), organizer, NOW);
  const notes = preview.moves.find((move) => move.fileId === SEED_IDS.notes);
  assert.equal(notes?.action, "copy");
  let seq = 0;
  const applied = applyMoves(seedNodes(), preview.moves, NOW, () => `made-${seq++}`);
  assert.equal(nodeById(applied.nodes, SEED_IDS.notes)?.parentId, SEED_IDS.downloads);
  const copy = applied.done.find((move) => move.fileId === SEED_IDS.notes);
  assert.ok(copy?.copyId);
  assert.equal(nodeById(applied.nodes, copy!.copyId!)?.name, "notes.txt");
  const restored = undoMoves(applied.nodes, applied.done);
  assert.equal(nodeById(restored, copy!.copyId!), undefined);
  assert.equal(nodeById(restored, SEED_IDS.notes)?.parentId, SEED_IDS.downloads);
});

test("an existing destination name is a clash and is not applied", () => {
  const nodes = [
    ...seedNodes(),
    { id: "dir-sorted-docs", parentId: SEED_IDS.downloads, name: "Documents", kind: "dir" as const, size: 0, mtime: 1 },
    { id: "file-already", parentId: "dir-sorted-docs", name: "notes.txt", kind: "file" as const, size: 10, mtime: 1 },
  ];
  const preview = previewOrganizer(nodes, seedOrganizer(), NOW);
  assert.equal(preview.moves.some((move) => move.fileId === SEED_IDS.notes), false);
  assert.ok(preview.clashes >= 1);
  assert.ok(preview.notes.some((item) => item.kind === "clash" && item.name === "notes.txt"));
  let seq = 0;
  const applied = applyMoves(nodes, preview.moves, NOW, () => `made-${seq++}`);
  assert.equal(applied.nodes.filter((node) => node.name === "notes.txt").length, 2);
});

test("identical text is one duplicate group and extras can move", () => {
  const groups = virtualDuplicates(seedNodes(), seedOrganizer());
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.files.length, 2);
  const keep = groups[0]!.files[0]!.id;
  const moves = duplicateMoves(groups[0]!, keep, seedNodes(), seedOrganizer());
  assert.equal(moves.length, 1);
  assert.match(moves[0]?.toPath ?? "", /Duplicates/);
  assert.equal(chosenMoves(moves, [moves[0]!.fileId]).length, 0);
});

test("large files sort by size and archive does not delete", () => {
  const large = virtualLarge(seedNodes(), seedOrganizer(), 10);
  assert.equal(large[0]?.name, "clip.mp4");
  assert.ok(large.every((file) => file.size >= 10 * 1024 * 1024));
  const moves = archiveMoves(large, seedNodes(), seedOrganizer());
  let seq = 0;
  const applied = applyMoves(seedNodes(), moves, NOW, () => `made-${seq++}`);
  assert.equal(nodeById(applied.nodes, SEED_IDS.video)?.name, "clip.mp4");
  assert.match(pathOf(applied.nodes, SEED_IDS.video), /Archive/);
  assert.equal(applied.nodes.filter((node) => node.id === SEED_IDS.video).length, 1);
});

test("a run report lists every line", () => {
  const text = reportText([{ at: 0, summary: "Moved 1", lines: ["move a -> b (Images)"] }]);
  assert.match(text, /Moved 1/);
  assert.match(text, /Images/);
});

test("a windows folder keeps backslashes and will not overwrite a name", () => {
  const organizer = seedOrganizer();
  organizer.rules = [
    {
      id: "docs",
      name: "Documents",
      enabled: true,
      exts: ["txt"],
      contains: "",
      regex: "",
      minMb: 0,
      olderDays: 0,
      dest: "{watch}/Documents",
      action: "copy",
    },
  ];
  const watch = "C:\\Users\\You\\Downloads";
  const open = previewDisk(watch, [{ name: "notes.txt", rel: "notes.txt", size: 20, mtime: NOW - 100 }], organizer, NOW);
  assert.equal(open.moves.length, 1);
  assert.equal(open.moves[0]?.action, "copy");
  assert.equal(open.moves[0]?.diskTo, "C:\\Users\\You\\Downloads\\Documents\\notes.txt");
  const blocked = previewDisk(
    watch,
    [
      { name: "notes.txt", rel: "notes.txt", size: 20, mtime: NOW - 100 },
      { name: "notes.txt", rel: "Documents/notes.txt", size: 20, mtime: NOW - 100 },
    ],
    organizer,
    NOW,
  );
  assert.equal(blocked.moves.length, 0);
  assert.equal(blocked.clashes, 1);
  assert.equal(blocked.settled, 1);
});

test("extensionless files keep full stem and use noext token", () => {
  const file: FsNode = { id: "file-readme", parentId: SEED_IDS.downloads, name: "README", kind: "file", size: 100, mtime: 1_760_000_000 };
  const watch = nodeById(seedNodes(), SEED_IDS.downloads)!;
  assert.deepEqual(destParts("{watch}/{ext}/{stem}", file, watch, "Downloads"), ["noext", "README"]);
});

test("windows backslash rule templates normalize cleanly without drive prefix", () => {
  const watch = "C:\\Users\\You\\Downloads";
  const watchStub: FsNode = { id: watch, parentId: null, name: "Downloads", kind: "dir", size: 0, mtime: NOW };
  const file: FsNode = { id: "f1", parentId: watch, name: "notes.txt", kind: "file", size: 20, mtime: NOW - 100 };
  assert.deepEqual(destParts("{watch}\\Documents\\Notes", file, watchStub, watch), ["Documents", "Notes"]);
  assert.deepEqual(destParts("c:\\users\\you\\downloads\\Docs", file, watchStub, watch), ["Docs"]);
});

test("windows disk preview treats paths case-insensitively and catches batch collisions", () => {
  const organizer = seedOrganizer();
  organizer.recursive = true;
  organizer.rules = [
    {
      id: "docs",
      name: "Documents",
      enabled: true,
      exts: ["txt"],
      contains: "",
      regex: "",
      minMb: 0,
      olderDays: 0,
      dest: "{watch}\\Documents",
      action: "move",
    },
  ];
  const watch = "C:\\Users\\You\\Downloads";
  const caseClash = previewDisk(
    watch,
    [
      { name: "notes.txt", rel: "notes.txt", size: 20, mtime: NOW - 100 },
      { name: "Notes.txt", rel: "documents/Notes.txt", size: 20, mtime: NOW - 100 },
    ],
    organizer,
    NOW,
  );
  assert.equal(caseClash.moves.length, 0);
  assert.equal(caseClash.clashes, 1);
  assert.equal(caseClash.settled, 1);

  const batchClash = previewDisk(
    watch,
    [
      { name: "dup.txt", rel: "a/dup.txt", size: 20, mtime: NOW - 100 },
      { name: "dup.txt", rel: "b/dup.txt", size: 20, mtime: NOW - 100 },
    ],
    organizer,
    NOW,
  );
  assert.equal(batchClash.moves.length, 1);
  assert.equal(batchClash.clashes, 1);
});

test("applyFolderStructure strips date/ext folders and switches modes cleanly", () => {
  assert.equal(applyFolderStructure("{watch}/Images/{year}-{month}", "flat"), "{watch}/Images");
  assert.equal(applyFolderStructure("{watch}/Images/{year}/{month}", "flat"), "{watch}/Images");
  assert.equal(applyFolderStructure("{watch}/Sorted/{ext}", "flat"), "{watch}/Sorted");
  assert.equal(applyFolderStructure("{watch}/Images/{year}-{month}", "year"), "{watch}/Images/{year}");
  assert.equal(applyFolderStructure("{watch}/Images", "year-month"), "{watch}/Images/{year}-{month}");
  assert.equal(applyFolderStructure("{watch}/Documents", "ext"), "{watch}/Documents/{ext}");
  assert.equal(applyFolderStructure("D:\\Photos\\{year}-{month}", "flat"), "D:\\Photos");
});

test("previewDisk supports absolute custom destinations outside the watched folder", () => {
  const organizer = seedOrganizer();
  organizer.rules = [
    {
      id: "ext-pdf",
      name: "PDFs to D",
      enabled: true,
      exts: ["pdf"],
      contains: "",
      regex: "",
      minMb: 0,
      olderDays: 0,
      dest: "D:\\Sorted\\PDFs",
      action: "move",
    },
  ];
  const res = previewDisk(
    "C:\\Users\\You\\Downloads",
    [{ name: "report.pdf", rel: "report.pdf", size: 500, mtime: NOW - 100 }],
    organizer,
    NOW,
  );
  assert.equal(res.moves.length, 1);
  assert.equal(res.moves[0]?.toPath, "D:\\Sorted\\PDFs\\report.pdf");
  assert.equal(res.moves[0]?.diskTo, "D:\\Sorted\\PDFs\\report.pdf");
});

