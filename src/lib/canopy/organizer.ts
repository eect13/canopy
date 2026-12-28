import type { DupFile, DupGroup, FsNode, LargeFile, NodeId, Organizer, PlannedMove, PreviewNote, PreviewResult, Rule, RuleAction } from "./types.ts";
import { addNode, ensureDir, extOf, isInside, moveFile, nodeById, pathOf, pathSegments, uniqueName } from "./vfs.ts";

const ALWAYS_SKIP = new Set([".ds_store", "desktop.ini", "thumbs.db"]);

export function defaultRules(): Rule[] {
  const quick: Array<[string, string[], string, boolean]> = [
    ["Images", ["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "tif", "tiff", "heic", "avif"], "{watch}/Images/{year}-{month}", true],
    ["Documents", ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "odt", "rtf", "md"], "{watch}/Documents", true],
    ["Videos", ["mp4", "mov", "avi", "mkv", "wmv", "webm", "m4v"], "{watch}/Videos/{year}", false],
    ["Music", ["mp3", "flac", "wav", "aac", "ogg", "m4a"], "{watch}/Music", false],
    ["Archives", ["zip", "rar", "7z", "tar", "gz", "bz2"], "{watch}/Archives", true],
    ["Installers", ["exe", "msi", "msix", "dmg", "pkg", "deb", "rpm"], "{watch}/Installers", false],
  ];
  return quick.map(([name, exts, dest, enabled]) => ({
    id: `rule-${name.toLowerCase()}`,
    name,
    enabled,
    exts,
    contains: "",
    regex: "",
    minMb: 0,
    olderDays: 0,
    dest,
    action: "move",
  }));
}

export function ruleMatches(rule: Rule, file: FsNode, now: number): boolean {
  if (!rule.enabled) return false;
  const ext = extOf(file.name);
  const exts = rule.exts.map((item) => item.toLowerCase().replace(/^\./, "")).filter(Boolean);
  if (exts.length > 0 && !exts.includes(ext)) return false;
  const contains = rule.contains.trim();
  if (contains && !file.name.toLowerCase().includes(contains.toLowerCase())) return false;
  const regex = rule.regex.trim();
  if (regex) {
    try {
      if (!new RegExp(regex, "i").test(file.name)) return false;
    } catch {
      return false;
    }
  }
  if (rule.minMb > 0 && file.size < rule.minMb * 1024 * 1024) return false;
  if (rule.olderDays > 0 && now - file.mtime < rule.olderDays * 86400) return false;
  if (exts.length === 0 && !contains && !regex && rule.minMb <= 0 && rule.olderDays <= 0) return false;
  return true;
}

function fnmatch(value: string, pattern: string): boolean {
  const body = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${body}$`, "i").test(value);
}

function excluded(name: string, rel: string, excludes: string): boolean {
  if (name.startsWith(".") || ALWAYS_SKIP.has(name.toLowerCase())) return true;
  for (const raw of excludes.split("\n")) {
    const pattern = raw.trim();
    if (!pattern || pattern.startsWith("#")) continue;
    if (fnmatch(name, pattern) || fnmatch(rel, pattern)) return true;
  }
  return false;
}

function relativeTo(nodes: FsNode[], ancestorId: NodeId, id: NodeId): string {
  const segments = pathSegments(nodes, id);
  const index = segments.findIndex((node) => node.id === ancestorId);
  if (index < 0) return segments.at(-1)?.name ?? "";
  return segments
    .slice(index + 1)
    .map((node) => node.name)
    .join("/");
}

export type FolderStructureMode = "flat" | "year" | "year-month" | "ext";

export function ruleHasCondition(rule: Rule): boolean {
  const exts = rule.exts.map((item) => item.toLowerCase().replace(/^\./, "")).filter(Boolean);
  return exts.length > 0 || rule.contains.trim().length > 0 || rule.regex.trim().length > 0 || rule.minMb > 0 || rule.olderDays > 0;
}

export function applyFolderStructure(dest: string, mode: FolderStructureMode): string {
  const trimmed = dest.trim();
  if (!trimmed) return mode === "flat" ? "{watch}/Sorted" : `{watch}/Sorted/${mode === "year" ? "{year}" : mode === "year-month" ? "{year}-{month}" : "{ext}"}`;
  const sep = trimmed.includes("\\") && !trimmed.includes("/") ? "\\" : "/";
  const trailing = /(?:[\\/]+(?:\{year\}-\{month\}|\{year\}[\\/]+\{month\}|\{year\}|\{month\}|\{day\}|\{ext\}))+$/i;
  const base = trimmed.replace(/[\\/]+$/, "").replace(trailing, "").replace(/[\\/]+$/, "");
  const cleanBase = base || "{watch}/Sorted";
  if (mode === "flat") return cleanBase;
  if (mode === "year") return `${cleanBase}${sep}{year}`;
  if (mode === "year-month") return `${cleanBase}${sep}{year}-{month}`;
  return `${cleanBase}${sep}{ext}`;
}

export function renderDestTemplate(template: string, file: FsNode, watch: FsNode, watchPath: string): string {
  const stamp = new Date(file.mtime * 1000);
  const rawExt = extOf(file.name);
  const ext = rawExt || "noext";
  const stem = rawExt ? file.name.slice(0, -(rawExt.length + 1)) : file.name;
  const watchNorm = watchPath.replace(/\\/g, "/").replace(/\/+$/, "");
  const values: Record<string, string> = {
    year: String(stamp.getFullYear()),
    month: String(stamp.getMonth() + 1).padStart(2, "0"),
    day: String(stamp.getDate()).padStart(2, "0"),
    ext,
    stem,
    name: file.name,
    watch: watchNorm,
    watchname: watch.name,
  };
  return template.replace(/\{([A-Za-z]+)\}/g, (token, key: string) => values[key.toLowerCase()] ?? token);
}

export function destParts(template: string, file: FsNode, watch: FsNode, watchPath: string): string[] {
  const watchNorm = watchPath.replace(/\\/g, "/").replace(/\/+$/, "");
  const rendered = renderDestTemplate(template, file, watch, watchPath);
  let relative = rendered.replace(/\\/g, "/").trim();
  const relLower = relative.toLowerCase();
  const watchLower = watchNorm.toLowerCase();
  if (watchNorm && relLower === watchLower) return [];
  if (watchNorm && relLower.startsWith(`${watchLower}/`)) relative = relative.slice(watchNorm.length + 1);
  return relative
    .split("/")
    .map((part) => part.trim())
    .filter((part) => part && part !== "." && part !== ".." && !/^[a-zA-Z]:$/.test(part));
}

function walk(nodes: FsNode[], dirId: NodeId, recursive: boolean, out: FsNode[], seen: Set<string>) {
  if (seen.has(dirId)) return;
  seen.add(dirId);
  for (const child of nodes.filter((node) => node.parentId === dirId)) {
    if (child.kind === "file") out.push(child);
    else if (recursive) walk(nodes, child.id, true, out, seen);
  }
}

function emptyPreview(): PreviewResult {
  return { moves: [], notes: [], fresh: 0, excluded: 0, unmatched: 0, clashes: 0, settled: 0 };
}

function ruleAction(rule: Rule): RuleAction {
  return rule.action === "copy" ? "copy" : "move";
}

function note(notes: PreviewNote[], kind: PreviewNote["kind"], name: string, path: string) {
  if (notes.filter((item) => item.kind === kind).length >= 40) return;
  notes.push({ kind, name, path });
}

function pathIndex(nodes: FsNode[]): Map<string, FsNode> {
  const map = new Map<string, FsNode>();
  for (const node of nodes) map.set(pathOf(nodes, node.id), node);
  return map;
}

export function previewOrganizer(nodes: FsNode[], organizer: Organizer, now: number): PreviewResult {
  const result = emptyPreview();
  const enabled = organizer.rules.filter((rule) => rule.enabled);
  const paths = pathIndex(nodes);

  for (const watchId of organizer.watchIds) {
    const watch = nodeById(nodes, watchId);
    if (!watch || watch.kind !== "dir") continue;
    const watchPath = pathOf(nodes, watch.id);
    const files: FsNode[] = [];
    walk(nodes, watch.id, organizer.recursive, files, new Set());
    for (const file of files) {
      if (!isInside(nodes, file.id, watch.id)) continue;
      const rel = relativeTo(nodes, watch.id, file.id);
      const fromPath = pathOf(nodes, file.id);
      if (now - file.mtime < 2) {
        result.fresh += 1;
        note(result.notes, "fresh", file.name, fromPath);
        continue;
      }
      if (excluded(file.name, rel, organizer.excludes)) {
        result.excluded += 1;
        note(result.notes, "skipped", file.name, fromPath);
        continue;
      }
      const rule = enabled.find((candidate) => ruleMatches(candidate, file, now));
      if (!rule) {
        result.unmatched += 1;
        note(result.notes, "unmatched", file.name, fromPath);
        continue;
      }
      const parts = destParts(rule.dest, file, watch, watchPath);
      if (parts.length === 0) continue;
      const destPath = `${watchPath}/${parts.join("/")}`;
      const parentPath = file.parentId ? pathOf(nodes, file.parentId) : "";
      if (parentPath === destPath) {
        result.settled += 1;
        note(result.notes, "settled", file.name, fromPath);
        continue;
      }
      const targetPath = `${destPath}/${file.name}`;
      const occupant = paths.get(targetPath);
      if (occupant && occupant.id !== file.id) {
        result.clashes += 1;
        note(result.notes, "clash", file.name, fromPath);
        continue;
      }
      result.moves.push({
        fileId: file.id,
        fromParentId: file.parentId ?? watch.id,
        watchId: watch.id,
        toParentParts: parts,
        name: file.name,
        rule: rule.name,
        fromPath,
        toPath: targetPath,
        action: ruleAction(rule),
        clash: false,
      });
    }
  }
  return result;
}

export function applyMoves(
  nodes: FsNode[],
  moves: PlannedMove[],
  now: number,
  idFactory: () => string,
): { nodes: FsNode[]; done: PlannedMove[] } {
  let next = nodes;
  const done: PlannedMove[] = [];
  for (const move of moves) {
    if (move.clash || move.diskFrom) continue;
    const file = nodeById(next, move.fileId);
    const watch = nodeById(next, move.watchId);
    if (!file || file.kind !== "file" || !watch || watch.kind !== "dir") continue;
    const ensured = ensureDir(next, watch.id, move.toParentParts, now, idFactory);
    if (move.action === "copy") {
      const name = uniqueName(ensured.nodes, ensured.id, file.name);
      const copyId = idFactory();
      next = addNode(ensured.nodes, { ...file, id: copyId, parentId: ensured.id, name });
      done.push({ ...move, copyId, toPath: pathOf(next, copyId) });
      continue;
    }
    next = moveFile(ensured.nodes, file.id, ensured.id);
    const moved = nodeById(next, file.id);
    done.push({ ...move, toPath: moved ? pathOf(next, moved.id) : move.toPath });
  }
  return { nodes: next, done };
}

export function undoMoves(nodes: FsNode[], moves: PlannedMove[]): FsNode[] {
  let next = nodes;
  for (const move of [...moves].reverse()) {
    if (move.diskFrom) continue;
    if (move.action === "copy" && move.copyId) {
      next = next.filter((node) => node.id !== move.copyId);
      continue;
    }
    const file = nodeById(next, move.fileId);
    const parent = nodeById(next, move.fromParentId);
    if (!file || file.kind !== "file" || !parent || parent.kind !== "dir") continue;
    next = moveFile(next, file.id, parent.id, move.name);
  }
  return next;
}

export type DiskScanFile = { name: string; rel: string; size: number; mtime: number };

function slashOf(path: string): string {
  return path.includes("\\") ? "\\" : "/";
}

export function joinDisk(dir: string, rel: string): string {
  const slash = slashOf(dir);
  const body = rel.replace(/[\\/]+/g, slash).replace(new RegExp(`^\\${slash}+`), "");
  return dir.replace(/[\\/]+$/, "") + slash + body;
}

export function previewDisk(watchPath: string, files: DiskScanFile[], organizer: Organizer, now: number): PreviewResult {
  const result = emptyPreview();
  const root = watchPath.replace(/[\\/]+$/, "");
  const enabled = organizer.rules.filter((rule) => rule.enabled);
  const relsLower = new Set(files.map((file) => file.rel.replace(/\\/g, "/").toLowerCase()));
  const plannedTargets = new Set<string>();
  const watchName = root.split(/[\\/]/).pop() || root;
  const watchStub: FsNode = { id: root, parentId: null, name: watchName, kind: "dir", size: 0, mtime: now };

  for (const file of files) {
    const rel = file.rel.replace(/\\/g, "/");
    const fromPath = joinDisk(root, rel);
    const stub: FsNode = { id: fromPath, parentId: root, name: file.name, kind: "file", size: file.size, mtime: file.mtime };
    if (now - file.mtime < 2) {
      result.fresh += 1;
      note(result.notes, "fresh", file.name, fromPath);
      continue;
    }
    if (excluded(file.name, rel, organizer.excludes)) {
      result.excluded += 1;
      note(result.notes, "skipped", file.name, fromPath);
      continue;
    }
    const rule = enabled.find((candidate) => ruleMatches(candidate, stub, now));
    if (!rule) {
      result.unmatched += 1;
      note(result.notes, "unmatched", file.name, fromPath);
      continue;
    }
    const renderedRaw = renderDestTemplate(rule.dest, stub, watchStub, root).trim();
    const renderedSlash = renderedRaw.replace(/\\/g, "/").replace(/\/+$/, "");
    const rootNorm = root.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    const isAbsWin = /^[a-zA-Z]:\//.test(renderedSlash) || renderedSlash.startsWith("//");
    const insideWatch =
      !isAbsWin ||
      renderedSlash.toLowerCase() === rootNorm ||
      renderedSlash.toLowerCase().startsWith(`${rootNorm}/`);

    if (!insideWatch) {
      const targetDir = renderedRaw.replace(/[\\/]+$/, "").replace(/[\\/]+/g, slashOf(renderedRaw));
      const parentFull = fromPath.slice(0, Math.max(0, fromPath.search(/[\\/][^\\/]*$/))).replace(/[\\/]+$/, "");
      if (parentFull.replace(/\\/g, "/").toLowerCase() === renderedSlash.toLowerCase()) {
        result.settled += 1;
        note(result.notes, "settled", file.name, fromPath);
        continue;
      }
      const toPath = joinDisk(targetDir, file.name);
      const toKey = toPath.replace(/\\/g, "/").toLowerCase();
      if (plannedTargets.has(toKey)) {
        result.clashes += 1;
        note(result.notes, "clash", file.name, fromPath);
        continue;
      }
      plannedTargets.add(toKey);
      result.moves.push({
        fileId: `disk:${fromPath}`,
        fromParentId: root,
        watchId: root,
        toParentParts: [],
        name: file.name,
        rule: rule.name,
        fromPath,
        toPath,
        action: ruleAction(rule),
        clash: false,
        diskFrom: fromPath,
        diskTo: toPath,
      });
      continue;
    }

    const parts = destParts(rule.dest, stub, watchStub, root);
    if (parts.length === 0) continue;
    const destRel = parts.join("/");
    const parentRel = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
    if (parentRel.toLowerCase() === destRel.toLowerCase()) {
      result.settled += 1;
      note(result.notes, "settled", file.name, fromPath);
      continue;
    }
    const toRel = `${destRel}/${file.name}`;
    const toRelLower = toRel.toLowerCase();
    const toPath = joinDisk(root, toRel);
    const toKey = toPath.replace(/\\/g, "/").toLowerCase();
    if ((relsLower.has(toRelLower) && toRelLower !== rel.toLowerCase()) || plannedTargets.has(toKey)) {
      result.clashes += 1;
      note(result.notes, "clash", file.name, fromPath);
      continue;
    }
    plannedTargets.add(toKey);
    result.moves.push({
      fileId: `disk:${fromPath}`,
      fromParentId: root,
      watchId: root,
      toParentParts: parts,
      name: file.name,
      rule: rule.name,
      fromPath,
      toPath,
      action: ruleAction(rule),
      clash: false,
      diskFrom: fromPath,
      diskTo: toPath,
    });
  }
  return result;
}

export function mergePreview(parts: PreviewResult[]): PreviewResult {
  return parts.reduce((acc, part) => ({
    moves: [...acc.moves, ...part.moves],
    notes: [...acc.notes, ...part.notes].slice(0, 200),
    fresh: acc.fresh + part.fresh,
    excluded: acc.excluded + part.excluded,
    unmatched: acc.unmatched + part.unmatched,
    clashes: acc.clashes + part.clashes,
    settled: acc.settled + part.settled,
  }), emptyPreview());
}

export function contentHash(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash, 33) ^ text.charCodeAt(i);
  return (hash >>> 0).toString(16);
}

export function duplicateGroups(files: DupFile[], minBytes: number): DupGroup[] {
  const buckets = new Map<string, DupFile[]>();
  for (const file of files) {
    if (!file.hash || file.size < minBytes) continue;
    const list = buckets.get(file.hash) ?? [];
    list.push(file);
    buckets.set(file.hash, list);
  }
  return [...buckets.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([hash, group]) => ({
      hash,
      size: group[0]?.size ?? 0,
      files: [...group].sort((left, right) => left.path.localeCompare(right.path)),
    }))
    .sort((left, right) => right.size - left.size || right.files.length - left.files.length);
}

function watchedFiles(nodes: FsNode[], organizer: Organizer): Array<{ file: FsNode; watch: FsNode; path: string }> {
  const out: Array<{ file: FsNode; watch: FsNode; path: string }> = [];
  for (const watchId of organizer.watchIds) {
    const watch = nodeById(nodes, watchId);
    if (!watch || watch.kind !== "dir") continue;
    const files: FsNode[] = [];
    walk(nodes, watch.id, organizer.recursive, files, new Set());
    for (const file of files) {
      if (!isInside(nodes, file.id, watch.id)) continue;
      out.push({ file, watch, path: pathOf(nodes, file.id) });
    }
  }
  return out;
}

export function virtualDuplicates(nodes: FsNode[], organizer: Organizer): DupGroup[] {
  const minBytes = Math.max(0, organizer.duplicateMinMb) * 1024 * 1024;
  const files: DupFile[] = [];
  for (const item of watchedFiles(nodes, organizer)) {
    if (!item.file.text) continue;
    files.push({
      id: item.file.id,
      name: item.file.name,
      path: item.path,
      size: item.file.size,
      hash: contentHash(item.file.text),
    });
  }
  return duplicateGroups(files, minBytes);
}

export function virtualLarge(nodes: FsNode[], organizer: Organizer, minMb: number): LargeFile[] {
  const minBytes = Math.max(0, minMb) * 1024 * 1024;
  return watchedFiles(nodes, organizer)
    .filter((item) => item.file.size >= minBytes)
    .map((item) => ({
      id: item.file.id,
      name: item.file.name,
      path: item.path,
      size: item.file.size,
      parentId: item.file.parentId,
      watchId: item.watch.id,
    }))
    .sort((left, right) => right.size - left.size || left.name.localeCompare(right.name));
}

export function archiveMoves(files: LargeFile[], nodes: FsNode[], organizer: Organizer, folder = ""): PlannedMove[] {
  const dest = folder || organizer.archiveDir?.trim() || "{watch}/Archive";
  const moves: PlannedMove[] = [];
  for (const file of files) {
    const node = nodeById(nodes, file.id);
    const watch = nodeById(nodes, file.watchId);
    if (!node || node.kind !== "file" || !watch || watch.kind !== "dir") continue;
    const watchPath = pathOf(nodes, watch.id);
    const parts = destParts(dest, node, watch, watchPath);
    if (parts.length === 0) continue;
    const parentPath = node.parentId ? pathOf(nodes, node.parentId) : "";
    const destPath = `${watchPath}/${parts.join("/")}`;
    if (parentPath === destPath) continue;
    moves.push({
      fileId: node.id,
      fromParentId: node.parentId ?? watch.id,
      watchId: watch.id,
      toParentParts: parts,
      name: node.name,
      rule: folder.includes("Duplicates") ? "Duplicates" : "Archive",
      fromPath: pathOf(nodes, node.id),
      toPath: `${destPath}/${node.name}`,
      action: "move",
      clash: false,
    });
  }
  return moves;
}

export function duplicateMoves(group: DupGroup, keepId: string, nodes: FsNode[], organizer: Organizer): PlannedMove[] {
  const extras = group.files.filter((file) => file.id !== keepId && !file.id.startsWith("disk:"));
  const large: LargeFile[] = [];
  for (const extra of extras) {
    const node = nodeById(nodes, extra.id);
    if (!node) continue;
    const watch = organizer.watchIds
      .map((id) => nodeById(nodes, id))
      .find((item): item is FsNode => !!item && item.kind === "dir" && isInside(nodes, node.id, item.id));
    if (!watch) continue;
    large.push({ id: node.id, name: node.name, path: extra.path, size: node.size, parentId: node.parentId, watchId: watch.id });
  }
  return archiveMoves(large, nodes, organizer, "{watch}/Duplicates");
}

export function diskKeepMoves(files: Array<{ from: string; name: string; watch: string }>, folder: string): PlannedMove[] {
  return files.map((file) => {
    const to = joinDisk(file.watch, `${folder}/${file.name}`);
    return {
      fileId: `disk:${file.from}`,
      fromParentId: file.watch,
      watchId: file.watch,
      toParentParts: [folder],
      name: file.name,
      rule: folder === "Duplicates" ? "Duplicates" : "Archive",
      fromPath: file.from,
      toPath: to,
      action: "move" as const,
      clash: false,
      diskFrom: file.from,
      diskTo: to,
    };
  });
}

export function reportText(history: Array<{ at: number; summary: string; lines: string[] }>): string {
  if (history.length === 0) return "No organizer runs yet.\n";
  return history
    .map((run) => [`# ${new Date(run.at).toISOString()}`, run.summary, ...run.lines].join("\n"))
    .join("\n\n")
    .concat("\n");
}

export function chosenMoves(moves: PlannedMove[], skippedIds: string[]): PlannedMove[] {
  const skipped = new Set(skippedIds);
  return moves.filter((move) => !move.clash && !skipped.has(move.fileId));
}

