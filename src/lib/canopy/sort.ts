import type { AppShortcut, EntryStat, FsNode, RecycleBinSortPos, ShelfItem, SortDir, SortKey } from "./types.ts";

const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function isBinTarget(target: string | undefined): boolean {
  return target?.trim().toLowerCase() === "shell:recyclebinfolder";
}

export function normStatKey(path: string | undefined): string {
  return (path ?? "").trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

export function compareNames(a: string, b: string): number {
  return nameCollator.compare(a, b);
}

export function defaultSortDir(sort: SortKey): SortDir {
  return sort === "size" || sort === "modified" ? "desc" : "asc";
}

export function effectiveSortDir(sort: SortKey, dir?: SortDir): SortDir {
  return dir === "asc" || dir === "desc" ? dir : defaultSortDir(sort);
}

export function nextSortChoice(
  currentSort: SortKey,
  currentDir: SortDir | undefined,
  picked: SortKey,
): { sort: SortKey; sortDir: SortDir } {
  if (picked === "custom") {
    return { sort: "custom", sortDir: "asc" };
  }
  if (picked === currentSort) {
    return {
      sort: picked,
      sortDir: effectiveSortDir(currentSort, currentDir) === "asc" ? "desc" : "asc",
    };
  }
  return { sort: picked, sortDir: defaultSortDir(picked) };
}

export function sortArrow(dir: SortDir): string {
  return dir === "asc" ? "↑" : "↓";
}

export function sortLabel(sort: SortKey): string {
  if (sort === "type") return "item type";
  if (sort === "modified") return "date modified";
  if (sort === "custom") return "custom order";
  return sort;
}

export function extOfName(name: string): string {
  const idx = name.lastIndexOf(".");
  if (idx <= 0 || idx === name.length - 1) return "";
  return name.slice(idx + 1).toLowerCase();
}

const SYSTEM_EXES = new Set([
  "explorer.exe",
  "wt.exe",
  "cmd.exe",
  "powershell.exe",
  "taskmgr.exe",
  "control.exe",
  "notepad.exe",
  "calc.exe",
  "snippingtool.exe",
  "mspaint.exe",
  "regedit.exe",
  "msinfo32.exe",
]);

export function appTypeKey(app: AppShortcut): { rank: number; label: string } {
  const raw = app.target.trim();
  const lower = raw.toLowerCase();
  if (isBinTarget(raw)) {
    return { rank: 0, label: "recycle-bin" };
  }
  if (
    lower.startsWith("ms-settings:") ||
    lower.startsWith("ms-screenclip:") ||
    lower.startsWith("shell:") ||
    SYSTEM_EXES.has(lower)
  ) {
    return { rank: 1, label: lower };
  }
  if (lower.startsWith("http://") || lower.startsWith("https://") || lower.endsWith(".url")) {
    return { rank: 4, label: "url" };
  }
  const ext = extOfName(raw);
  if (ext === "exe" || ext === "bat" || ext === "cmd") {
    return { rank: 2, label: ext };
  }
  if (ext === "lnk" || ext === "appref-ms") {
    return { rank: 3, label: ext };
  }
  if (ext === "") {
    return { rank: 5, label: "" };
  }
  return { rank: 5, label: ext };
}

export function sortApps(
  apps: AppShortcut[],
  sort: SortKey,
  sortDir?: SortDir,
  recycleBinPos: RecycleBinSortPos = "first",
  stats?: Record<string, EntryStat>,
): AppShortcut[] {
  if (sort === "custom") return apps;

  const dir = effectiveSortDir(sort, sortDir);
  const sign = dir === "asc" ? 1 : -1;

  let bins: AppShortcut[] = [];
  let rest: AppShortcut[] = apps;
  if (recycleBinPos !== "normal") {
    bins = [];
    rest = [];
    for (const app of apps) {
      if (isBinTarget(app.target)) bins.push(app);
      else rest.push(app);
    }
  } else {
    rest = [...apps];
  }

  const sorted = [...rest].sort((a, b) => {
    if (sort === "type") {
      const ka = appTypeKey(a);
      const kb = appTypeKey(b);
      if (ka.rank !== kb.rank) return (ka.rank - kb.rank) * sign;
      const byLabel = compareNames(ka.label, kb.label);
      if (byLabel !== 0) return byLabel * sign;
      return compareNames(a.name, b.name);
    }
    if (sort === "size") {
      const sa = stats?.[normStatKey(a.target)]?.size ?? 0;
      const sb = stats?.[normStatKey(b.target)]?.size ?? 0;
      if (sa !== sb) return (sa - sb) * sign;
      return compareNames(a.name, b.name);
    }
    if (sort === "modified") {
      const ma = stats?.[normStatKey(a.target)]?.mtime ?? 0;
      const mb = stats?.[normStatKey(b.target)]?.mtime ?? 0;
      if (ma !== mb) return (ma - mb) * sign;
      return compareNames(a.name, b.name);
    }
    return compareNames(a.name, b.name) * sign;
  });

  if (recycleBinPos === "first" && bins.length > 0) return [...bins, ...sorted];
  if (recycleBinPos === "last" && bins.length > 0) return [...sorted, ...bins];
  return sorted;
}

export function sortDiskEntries<T extends { name: string; kind: "file" | "dir"; size: number; mtime: number }>(
  entries: T[],
  sort: SortKey,
  sortDir?: SortDir,
  customOrder?: string[],
): T[] {
  if (sort === "custom") {
    const rank = new Map((customOrder ?? []).map((name, index) => [name.toLowerCase(), index]));
    const fallback = rank.size;
    return [...entries].sort((a, b) => {
      const ra = rank.has(a.name.toLowerCase()) ? rank.get(a.name.toLowerCase())! : fallback;
      const rb = rank.has(b.name.toLowerCase()) ? rank.get(b.name.toLowerCase())! : fallback;
      if (ra !== rb) return ra - rb;
      if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
      return compareNames(a.name, b.name);
    });
  }

  const dir = effectiveSortDir(sort, sortDir);
  const sign = dir === "asc" ? 1 : -1;

  const dirs = entries.filter((e) => e.kind === "dir").sort((a, b) => {
    if (sort === "modified" && a.mtime !== b.mtime) {
      return (a.mtime - b.mtime) * sign;
    }
    if (sort === "name") {
      return compareNames(a.name, b.name) * sign;
    }
    return compareNames(a.name, b.name);
  });

  const files = entries.filter((e) => e.kind !== "dir").sort((a, b) => {
    if (sort === "size" && a.size !== b.size) {
      return (a.size - b.size) * sign;
    }
    if (sort === "modified" && a.mtime !== b.mtime) {
      return (a.mtime - b.mtime) * sign;
    }
    if (sort === "type") {
      const ea = extOfName(a.name);
      const eb = extOfName(b.name);
      const byExt = compareNames(ea, eb);
      if (byExt !== 0) return byExt * sign;
      return compareNames(a.name, b.name);
    }
    return compareNames(a.name, b.name) * sign;
  });

  return [...dirs, ...files];
}

export function sortVirtualNodes(nodes: FsNode[], sort: SortKey, sortDir?: SortDir, order: string[] = []): FsNode[] {
  if (sort === "custom") {
    const rank = new Map(order.map((id, index) => [id, index]));
    return [...nodes].sort((a, b) => {
      const left = rank.has(a.id) ? rank.get(a.id)! : order.length;
      const right = rank.has(b.id) ? rank.get(b.id)! : order.length;
      if (left !== right) return left - right;
      if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
      return compareNames(a.name, b.name);
    });
  }

  const dir = effectiveSortDir(sort, sortDir);
  const sign = dir === "asc" ? 1 : -1;

  const dirs = nodes.filter((item) => item.kind === "dir").sort((a, b) => {
    if (sort === "modified" && a.mtime !== b.mtime) {
      return (a.mtime - b.mtime) * sign;
    }
    if (sort === "name") {
      return compareNames(a.name, b.name) * sign;
    }
    return compareNames(a.name, b.name);
  });

  const files = nodes.filter((item) => item.kind !== "dir").sort((a, b) => {
    if (sort === "size" && a.size !== b.size) {
      return (a.size - b.size) * sign;
    }
    if (sort === "modified" && a.mtime !== b.mtime) {
      return (a.mtime - b.mtime) * sign;
    }
    if (sort === "type") {
      const byExt = compareNames(extOfName(a.name), extOfName(b.name));
      if (byExt !== 0) return byExt * sign;
      return compareNames(a.name, b.name);
    }
    return compareNames(a.name, b.name) * sign;
  });

  return [...dirs, ...files];
}

export function sortShelfItems(
  items: ShelfItem[],
  nodes: FsNode[],
  sort: SortKey,
  sortDir?: SortDir,
  customOrder?: string[],
  stats?: Record<string, EntryStat>,
): ShelfItem[] {
  if (sort === "custom") {
    const rank = new Map((customOrder ?? items.map((item) => item.id)).map((id, index) => [id, index]));
    return [...items].sort((a, b) => (rank.get(a.id) ?? items.length) - (rank.get(b.id) ?? items.length));
  }

  const dir = effectiveSortDir(sort, sortDir);
  const sign = dir === "asc" ? 1 : -1;
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));

  const metaOf = (item: ShelfItem): { isNote: boolean; isDir: boolean; name: string; size: number; mtime: number; ext: string } => {
    if (item.type === "note") {
      return { isNote: true, isDir: false, name: item.body.trim().slice(0, 64), size: item.body.length, mtime: 0, ext: "note" };
    }
    if (item.type === "diskPin") {
      const stat = stats?.[normStatKey(item.path)];
      const isDir = (stat?.kind ?? item.kind) === "dir";
      return {
        isNote: false,
        isDir,
        name: item.name,
        size: isDir ? 0 : (stat?.size ?? 0),
        mtime: stat?.mtime ?? 0,
        ext: isDir ? "" : extOfName(item.name),
      };
    }
    const node = nodeMap.get(item.nodeId);
    const isDir = node?.kind === "dir";
    const name = node?.name ?? "";
    return {
      isNote: false,
      isDir,
      name,
      size: isDir ? 0 : (node?.size ?? 0),
      mtime: node?.mtime ?? 0,
      ext: isDir ? "" : extOfName(name),
    };
  };

  const notes = items.filter((item) => item.type === "note");
  const pins = items.filter((item) => item.type !== "note");

  const sortedPins = [...pins].sort((a, b) => {
    const la = metaOf(a);
    const lb = metaOf(b);
    if (la.isDir !== lb.isDir) return la.isDir ? -1 : 1;
    if (la.isDir && lb.isDir) {
      if (sort === "modified" && la.mtime !== lb.mtime) return (la.mtime - lb.mtime) * sign;
      return compareNames(la.name, lb.name) * sign;
    }
    if (sort === "size" && la.size !== lb.size) return (la.size - lb.size) * sign;
    if (sort === "modified" && la.mtime !== lb.mtime) return (la.mtime - lb.mtime) * sign;
    if (sort === "type") {
      const byExt = compareNames(la.ext, lb.ext);
      if (byExt !== 0) return byExt * sign;
      return compareNames(la.name, lb.name);
    }
    return compareNames(la.name, lb.name) * sign;
  });

  if (sort === "type") {
    return dir === "asc" ? [...notes, ...sortedPins] : [...sortedPins, ...notes];
  }
  return [...notes, ...sortedPins];
}
