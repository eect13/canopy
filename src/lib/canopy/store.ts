import { create } from "zustand";
import { applyMoves, chosenMoves, mergePreview, previewArbor, previewDisk, undoMoves } from "./arbor.ts";
import { deskConflicts } from "./conflicts.ts";
import { newPlace, seedDisplays, separate, snap } from "./layout.ts";
import { seedNodes, seedOrganizer, seedPages } from "./seed.ts";
import { runningInWindowsApp, scanFolder, transferFiles, undoTransfers, watchFolders } from "./autostart.ts";
import { isDiskPath } from "./paths.ts";
import { isTint } from "./tints.ts";
import type { Display, Frame, FsNode, IconSize, NodeId, Organizer, Page, Place, PlannedMove, PreviewNote, Rule, RunRecord, ShelfItem, Wallpaper } from "./types.ts";
import { addNode, ensurePath, moveFile, moveNode, nodeById, pathOf, uniqueName } from "./vfs.ts";

const KEY = "canopy.workspace.v7";

export const DEFAULT_FRAME: Frame = { x: 16, y: 376, w: 720, h: 368, maximized: false };
export const DEFAULT_SEARCH_AT = { x: 28, y: 16 };

type Persisted = {
  pages: Page[];
  pageId: string;
  displays: Display[];
  displayId: string;
  wallpaper: Wallpaper;
  nodes: FsNode[];
  organizer: Organizer;
  snap: boolean;
  startHidden: boolean;
  autoStart: boolean;
  keysOn: boolean;
  iconSize: IconSize;
  searchWidget: boolean;
  searchAt: { x: number; y: number };
  frame: Frame;
  lastBatch: PlannedMove[];
};

type CanopyState = Persisted & {
  hiddenDisplayIds: string[];
  arborOpen: boolean;
  selectedId: NodeId | null;
  dropTargetId: string | null;
  previewMoves: PlannedMove[];
  previewNotes: PreviewNote[];
  skippedIds: string[];
  status: string;
  confirm: "apply" | "reset" | "import" | null;
  pendingImport: Persisted | null;
  query: string;
  hydrate: () => void;
  setPage: (id: string) => void;
  setDisplay: (id: string) => void;
  addDisplay: () => void;
  renameDisplay: (id: string, name: string) => void;
  resizeDisplay: (id: string, width: number, height: number) => void;
  removeDisplay: (id: string) => void;
  setWallpaper: (wallpaper: Wallpaper) => void;
  addPage: () => void;
  renamePage: (id: string, name: string) => void;
  removePage: (id: string) => void;
  addPlace: (kind: Place["kind"]) => void;
  updatePlace: (id: string, patch: Partial<Place>, persist?: boolean) => void;
  movePlace: (id: string, x: number, y: number, persist?: boolean) => void;
  resizePlace: (id: string, w: number, h: number, persist?: boolean) => void;
  removePlace: (id: string) => void;
  duplicatePlace: (id: string) => void;
  addNote: (placeId: string) => void;
  writeNote: (placeId: string, itemId: string, body: string) => void;
  pinNode: (nodeId: NodeId) => void;
  removeItem: (placeId: string, itemId: string) => void;
  setCwd: (placeId: string, cwdId: NodeId) => void;
  setLocation: (placeId: string, raw: string) => void;
  addFile: (parentId: NodeId, name: string) => void;
  addFolder: (parentId: NodeId, name: string) => void;
  addRoot: (name: string) => void;
  toggleWatch: (id: NodeId) => void;
  addDiskWatch: (path: string) => void;
  removeDiskWatch: (path: string) => void;
  toggleSkipped: (id: string) => void;
  patchOrganizer: (patch: Partial<Organizer>) => void;
  patchRule: (id: string, patch: Partial<Rule>) => void;
  addRule: () => void;
  removeRule: (id: string) => void;
  moveRule: (id: string, direction: -1 | 1) => void;
  preview: () => Promise<void>;
  requestApply: () => void;
  apply: () => Promise<void>;
  undo: () => Promise<void>;
  ask: (which: "apply" | "reset" | "import" | null) => void;
  reset: () => void;
  rollPlaces: (collapsed: boolean) => void;
  exportSnapshot: () => string;
  stageImport: (raw: string) => void;
  commitImport: () => void;
  toggleHidden: () => void;
  toggleArbor: () => void;
  toggleSnap: () => void;
  setStartHidden: (on: boolean) => void;
  setAutoStart: (on: boolean) => void;
  setIconSize: (size: IconSize) => void;
  setSearchWidget: (on: boolean) => void;
  setSearchAt: (x: number, y: number, persist?: boolean) => void;
  setFrame: (patch: Partial<Frame>, persist?: boolean) => void;
  setKeysOn: (on: boolean) => void;
  select: (id: NodeId | null) => void;
  setQuery: (query: string) => void;
  setDropTarget: (id: string | null) => void;
  dropOnPlace: (fileId: NodeId, placeId: string) => void;
  tickAuto: () => void;
};

function leafName(path: string): string {
  const parts = path.trim().replace(/[\\/]+$/, "").split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? "";
}

function uid(prefix: string): string {
  const rand = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(16).slice(2);
  return `${prefix}-${rand}`;
}

function prunePins(pages: Page[], nodes: FsNode[]): Page[] {
  return pages.map((page) => ({
    ...page,
    places: page.places.map((place) => ({
      ...place,
      items: place.items.filter((item) => item.type !== "pin" || nodes.some((node) => node.id === item.nodeId)),
    })),
  }));
}

function fresh(): Persisted {
  const pages = seedPages();
  return {
    pages,
    pageId: pages[0]?.id ?? "page-home",
    displays: seedDisplays(),
    displayId: "display-1",
    wallpaper: "grove",
    nodes: seedNodes(),
    organizer: seedOrganizer(),
    snap: true,
    startHidden: false,
    autoStart: false,
    keysOn: false,
    iconSize: "medium",
    searchWidget: false,
    searchAt: DEFAULT_SEARCH_AT,
    frame: DEFAULT_FRAME,
    lastBatch: [],
  };
}

function isPersisted(value: unknown): value is Persisted {
  if (!value || typeof value !== "object") return false;
  const data = value as Persisted;
  return Array.isArray(data.pages) && data.pages.length > 0 && Array.isArray(data.nodes) && !!data.organizer;
}

function usedDisplays(displays: Display[], pages: Page[]): Display[] {
  const used = new Set(pages.flatMap((page) => page.places.map((place) => place.displayId)));
  const next = displays.filter((display, index) => index === 0 || used.has(display.id));
  return next.length ? next : seedDisplays();
}

function searchAtOf(value: unknown): { x: number; y: number } {
  const point = value as { x?: unknown; y?: unknown } | null | undefined;
  const x = Number(point?.x);
  const y = Number(point?.y);
  return {
    x: Number.isFinite(x) ? Math.min(4000, Math.max(0, x)) : DEFAULT_SEARCH_AT.x,
    y: Number.isFinite(y) ? Math.min(3000, Math.max(0, y)) : DEFAULT_SEARCH_AT.y,
  };
}

function frameOf(value: Partial<Frame> | undefined): Frame {
  const x = Number(value?.x);
  const y = Number(value?.y);
  const w = Number(value?.w);
  const h = Number(value?.h);
  return {
    x: Number.isFinite(x) ? x : DEFAULT_FRAME.x,
    y: Number.isFinite(y) ? y : DEFAULT_FRAME.y,
    w: Number.isFinite(w) && w >= 360 ? w : DEFAULT_FRAME.w,
    h: Number.isFinite(h) && h >= 240 ? h : DEFAULT_FRAME.h,
    maximized: value?.maximized === true,
  };
}

function normalizeHistory(value: unknown): RunRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is RunRecord => !!item && typeof item === "object" && typeof (item as RunRecord).summary === "string" && Array.isArray((item as RunRecord).lines))
    .slice(-40)
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : "run",
      at: Number(item.at) || 0,
      summary: item.summary,
      lines: item.lines.filter((line): line is string => typeof line === "string").slice(0, 80),
    }));
}

function previewStatus(result: { moves: PlannedMove[]; fresh: number; excluded: number; unmatched: number; clashes: number; settled: number }, diskWaiting: boolean): string {
  const chosen = result.moves.filter((move) => !move.clash);
  const copies = chosen.filter((move) => move.action === "copy").length;
  const shifts = chosen.length - copies;
  const parts = [`${shifts} to move`];
  if (copies) parts.push(`${copies} to copy`);
  if (result.settled) parts.push(`${result.settled} already there`);
  if (result.clashes) parts.push(`${result.clashes} name clash`);
  if (result.excluded) parts.push(`${result.excluded} skipped`);
  if (result.unmatched) parts.push(`${result.unmatched} unmatched`);
  if (result.fresh) parts.push(`${result.fresh} still arriving`);
  if (diskWaiting) parts.push("Windows folders wait for the Windows app");
  return parts.join(" · ");
}

function normalize(data: Persisted): Persisted {
  const displays = usedDisplays(data.displays?.length ? data.displays : seedDisplays(), data.pages);
  const displayId = displays.some((item) => item.id === data.displayId) ? data.displayId : displays[0].id;
  const iconSize = data.iconSize === "small" || data.iconSize === "large" ? data.iconSize : "medium";
  return {
    ...data,
    displays,
    displayId,
    wallpaper: data.wallpaper === "plain" ? "plain" : "grove",
    organizer: {
      ...data.organizer,
      watchIds: Array.isArray(data.organizer.watchIds) ? data.organizer.watchIds : [],
      diskWatches: Array.isArray(data.organizer.diskWatches)
        ? data.organizer.diskWatches.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
        : [],
      recursive: data.organizer.recursive === true,
      auto: data.organizer.auto === true,
      excludes: typeof data.organizer.excludes === "string" ? data.organizer.excludes : "",
      archiveDir: typeof data.organizer.archiveDir === "string" && data.organizer.archiveDir.trim() ? data.organizer.archiveDir : "{watch}/Archive",
      duplicateMinMb: Number(data.organizer.duplicateMinMb) > 0 ? Number(data.organizer.duplicateMinMb) : 0,
      history: normalizeHistory(data.organizer.history),
      rules: Array.isArray(data.organizer.rules)
        ? data.organizer.rules.map((rule) => ({
            ...rule,
            name: rule.name || "Rule",
            enabled: rule.enabled !== false,
            exts: Array.isArray(rule.exts) ? rule.exts : [],
            contains: rule.contains ?? "",
            regex: rule.regex ?? "",
            minMb: Number(rule.minMb) > 0 ? Number(rule.minMb) : 0,
            olderDays: Number(rule.olderDays) > 0 ? Number(rule.olderDays) : 0,
            dest: rule.dest || "{watch}/Sorted",
            action: rule.action === "copy" ? "copy" : "move",
          }))
        : [],
    },
    startHidden: data.startHidden === true,
    autoStart: data.autoStart === true,
    keysOn: data.keysOn === true,
    iconSize,
    searchWidget: data.searchWidget === true,
    searchAt: searchAtOf(data.searchAt),
    frame: frameOf(data.frame),
    pages: data.pages.map((page) => ({
      ...page,
      places: page.places.map((place) => ({
        ...place,
        displayId: place.displayId || displays[0].id,
        order: place.order && typeof place.order === "object" ? place.order : {},
        sort: place.sort === "custom" || place.sort === "type" || place.sort === "size" || place.sort === "modified" ? place.sort : "name",
        tint: isTint(place.tint) ? place.tint : "none",
        location: typeof place.location === "string" ? place.location : "",
        items: (Array.isArray(place.items) ? place.items : []).filter(
          (item) => !(item.type === "note" && item.body === "Notes stay on the shelf."),
        ),
      })),
    })),
  };
}

function write(data: Persisted) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Private mode can refuse storage. The desk still works for this visit.
  }
}

function persistedOf(state: Persisted): Persisted {
  return {
    pages: state.pages,
    pageId: state.pageId,
    displays: state.displays,
    displayId: state.displayId,
    wallpaper: state.wallpaper,
    nodes: state.nodes,
    organizer: state.organizer,
    snap: state.snap,
    startHidden: state.startHidden,
    autoStart: state.autoStart,
    keysOn: state.keysOn,
    iconSize: state.iconSize,
    searchWidget: state.searchWidget,
    searchAt: state.searchAt,
    frame: state.frame,
    lastBatch: state.lastBatch,
  };
}

function withPage(pages: Page[], pageId: string, edit: (page: Page) => Page): Page[] {
  return pages.map((page) => (page.id === pageId ? edit(page) : page));
}

export const useCanopy = create<CanopyState>((set, get) => ({
  ...fresh(),
  hiddenDisplayIds: [],
  arborOpen: false,
  selectedId: null,
  dropTargetId: null,
  previewMoves: [],
  previewNotes: [],
  skippedIds: [],
  status: "",
  confirm: null,
  pendingImport: null,
  query: "",
  hydrate: () => {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!isPersisted(parsed)) return;
      let next = normalize(parsed);
      if (typeof window !== "undefined" && next.displays.length === 1) {
        const screenW = window.screen?.width ?? 0;
        const screenH = window.screen?.height ?? 0;
        const only = next.displays[0];
        if (only.width === 1440 && only.height === 900 && screenW >= 1440 && screenH >= 900) {
          next = { ...next, displays: [{ ...only, width: screenW, height: screenH }] };
        }
      }
      write(next);
      const hiddenDisplayIds = next.startHidden ? next.displays.map((item) => item.id) : [];
      const pages = prunePins(next.pages, next.nodes);
      set({ ...next, pages, hiddenDisplayIds, previewMoves: [], previewNotes: [], skippedIds: [], status: "", confirm: null });
    } catch {
      // Ignore a damaged save and keep the sample desk.
    }
  },
  setPage: (id) => {
    const next = { ...persistedOf(get()), pageId: id };
    write(next);
    set({ pageId: id, selectedId: null });
  },
  setDisplay: (id) => {
    if (!get().displays.some((item) => item.id === id)) return;
    const next = { ...persistedOf(get()), displayId: id };
    write(next);
    set({ displayId: id, selectedId: null });
  },
  addDisplay: () => {
    const display: Display = {
      id: uid("display"),
      name: `Display ${get().displays.length + 1}`,
      width: 1600,
      height: 900,
    };
    const next = { ...persistedOf(get()), displays: [...get().displays, display], displayId: display.id };
    write(next);
    set({ displays: next.displays, displayId: display.id });
  },
  renameDisplay: (id, name) => {
    const displays = get().displays.map((item) => (item.id === id ? { ...item, name: name.trim() || item.name } : item));
    const next = { ...persistedOf(get()), displays };
    write(next);
    set({ displays });
  },
  resizeDisplay: (id, width, height) => {
    const safeWidth = Math.max(1, Math.round(width) || 1);
    const safeHeight = Math.max(1, Math.round(height) || 1);
    const displays = get().displays.map((item) => (item.id === id ? { ...item, width: safeWidth, height: safeHeight } : item));
    const next = { ...persistedOf(get()), displays };
    write(next);
    set({ displays });
  },
  removeDisplay: (id) => {
    const displays = get().displays;
    if (displays.length < 2) return;
    const fallback = displays.find((item) => item.id !== id);
    if (!fallback) return;
    const pages = get().pages.map((page) => ({
      ...page,
      places: page.places.map((place) => (place.displayId === id ? { ...place, displayId: fallback.id } : place)),
    }));
    const nextDisplays = displays.filter((item) => item.id !== id);
    const displayId = get().displayId === id ? fallback.id : get().displayId;
    const next = { ...persistedOf(get()), pages, displays: nextDisplays, displayId };
    write(next);
    set({ pages, displays: nextDisplays, displayId });
  },
  setWallpaper: (wallpaper) => {
    const next = { ...persistedOf(get()), wallpaper };
    write(next);
    set({ wallpaper });
  },
  addPage: () => {
    const page: Page = { id: uid("page"), name: `Page ${get().pages.length + 1}`, places: [] };
    const next = { ...persistedOf(get()), pages: [...get().pages, page], pageId: page.id };
    write(next);
    set({ pages: next.pages, pageId: page.id });
  },
  renamePage: (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const pages = get().pages.map((page) => (page.id === id ? { ...page, name: trimmed } : page));
    const next = { ...persistedOf(get()), pages };
    write(next);
    set({ pages });
  },
  removePage: (id) => {
    const pages = get().pages;
    if (pages.length < 2) return;
    const nextPages = pages.filter((page) => page.id !== id);
    const pageId = get().pageId === id ? nextPages[0].id : get().pageId;
    const next = { ...persistedOf(get()), pages: nextPages, pageId };
    write(next);
    set({ pages: nextPages, pageId, selectedId: null });
  },
  addPlace: (kind) => {
    const state = get();
    const page = state.pages.find((item) => item.id === state.pageId);
    if (!page) return;
    const place = newPlace(kind, page.places.length, state.displayId, null);
    const pos = separate(24, 24, place.w, place.h, page.places.filter((item) => item.displayId === state.displayId));
    place.x = snap(pos.x, state.snap);
    place.y = snap(pos.y, state.snap);
    const pages = withPage(state.pages, state.pageId, (current) => ({ ...current, places: [...current.places, place] }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages });
  },
  updatePlace: (id, patch, persist = true) => {
    const pages = withPage(get().pages, get().pageId, (page) => ({
      ...page,
      places: page.places.map((place) => (place.id === id ? { ...place, ...patch } : place)),
    }));
    if (persist) write({ ...persistedOf(get()), pages });
    set({ pages });
  },
  movePlace: (id, x, y, persist = true) => {
    const state = get();
    const page = state.pages.find((item) => item.id === state.pageId);
    const place = page?.places.find((item) => item.id === id);
    if (!page || !place) return;
    const snapped = { x: snap(x, state.snap), y: snap(y, state.snap) };
    get().updatePlace(id, snapped, persist);
  },
  resizePlace: (id, w, h, persist = true) => {
    const enabled = get().snap;
    get().updatePlace(id, { w: Math.max(240, snap(w, enabled)), h: Math.max(160, snap(h, enabled)) }, persist);
  },
  removePlace: (id) => {
    const pages = withPage(get().pages, get().pageId, (page) => ({
      ...page,
      places: page.places.filter((place) => place.id !== id),
    }));
    const next = { ...persistedOf(get()), pages };
    write(next);
    set({ pages });
  },
  duplicatePlace: (id) => {
    const page = get().pages.find((item) => item.id === get().pageId);
    const source = page?.places.find((place) => place.id === id);
    if (!page || !source) return;
    const copy: Place = {
      ...source,
      id: uid("place"),
      title: `${source.title} copy`,
      x: source.x + 24,
      y: source.y + 24,
      items: source.items.map((item) => ({ ...item, id: uid("item") })),
    };
    const pages = withPage(get().pages, get().pageId, (current) => ({ ...current, places: [...current.places, copy] }));
    const next = { ...persistedOf(get()), pages };
    write(next);
    set({ pages });
  },
  addNote: (placeId) => {
    const item: ShelfItem = { id: uid("note"), type: "note", body: "" };
    const pages = withPage(get().pages, get().pageId, (page) => ({
      ...page,
      places: page.places.map((place) => (place.id === placeId ? { ...place, items: [item, ...place.items] } : place)),
    }));
    const next = { ...persistedOf(get()), pages };
    write(next);
    set({ pages });
  },
  writeNote: (placeId, itemId, body) => {
    const pages = withPage(get().pages, get().pageId, (page) => ({
      ...page,
      places: page.places.map((place) =>
        place.id === placeId
          ? {
              ...place,
              items: place.items.map((item) => (item.id === itemId && item.type === "note" ? { ...item, body } : item)),
            }
          : place,
      ),
    }));
    const next = { ...persistedOf(get()), pages };
    write(next);
    set({ pages });
  },
  pinNode: (nodeId) => {
    const state = get();
    const node = nodeById(state.nodes, nodeId);
    if (!node) return;
    let pages = state.pages;
    let page = pages.find((item) => item.id === state.pageId);
    if (!page) return;
    let shelf = page.places.find((place) => place.kind === "shelf");
    if (!shelf) {
      shelf = newPlace("shelf", page.places.length, state.displayId);
      shelf.title = "Pinned";
      pages = withPage(pages, state.pageId, (current) => ({ ...current, places: [...current.places, shelf!] }));
      page = pages.find((item) => item.id === state.pageId)!;
    }
    const shelfId = shelf.id;
    if (page.places.some((place) => place.items.some((item) => item.type === "pin" && item.nodeId === nodeId))) return;
    const item: ShelfItem = { id: uid("pin"), type: "pin", nodeId };
    pages = withPage(pages, state.pageId, (current) => ({
      ...current,
      places: current.places.map((place) => (place.id === shelfId ? { ...place, items: [item, ...place.items] } : place)),
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages, status: `Pinned ${node.name}` });
  },
  removeItem: (placeId, itemId) => {
    const pages = withPage(get().pages, get().pageId, (page) => ({
      ...page,
      places: page.places.map((place) =>
        place.id === placeId ? { ...place, items: place.items.filter((item) => item.id !== itemId) } : place,
      ),
    }));
    const next = { ...persistedOf(get()), pages };
    write(next);
    set({ pages });
  },
  setCwd: (placeId, cwdId) => get().updatePlace(placeId, { cwdId }),
  setLocation: (placeId, raw) => {
    const state = get();
    const page = state.pages.find((item) => item.id === state.pageId);
    const place = page?.places.find((item) => item.id === placeId);
    if (!place) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      const pages = withPage(state.pages, state.pageId, (current) => ({
        ...current,
        places: current.places.map((item) =>
          item.id === placeId
            ? item.kind === "portal"
              ? { ...item, location: "", rootId: null, cwdId: null }
              : { ...item, location: "" }
            : item,
        ),
      }));
      const next = { ...persistedOf(state), pages };
      write(next);
      set({ pages, status: place.kind === "portal" ? "This portal is not pointed at a folder." : "Location cleared." });
      return;
    }
    if (place.kind === "shelf" || isDiskPath(trimmed)) {
      const previousLeaf = leafName(place.location);
      const nextLeaf = leafName(trimmed);
      const title =
        place.kind === "portal" && (place.title === "Portal" || (previousLeaf !== "" && place.title === previousLeaf))
          ? nextLeaf || place.title
          : place.title;
      const pages = withPage(state.pages, state.pageId, (current) => ({
        ...current,
        places: current.places.map((item) =>
          item.id === placeId
            ? item.kind === "portal"
              ? { ...item, title, location: trimmed, rootId: null, cwdId: null }
              : { ...item, location: trimmed }
            : item,
        ),
      }));
      const next = { ...persistedOf(state), pages };
      write(next);
      const status =
        place.kind === "shelf"
          ? "Location saved."
          : isDiskPath(trimmed) && !runningInWindowsApp()
            ? "Saved. This folder lists when Canopy runs on Windows."
            : `Opened ${trimmed}`;
      set({ pages, status });
      return;
    }
    const parts = trimmed.split(/[\\/]+/).filter((part) => part && part !== "." && part !== "..");
    const made = ensurePath(state.nodes, parts, Math.floor(Date.now() / 1000), () => uid("dir"));
    if (!made.id) {
      set({ status: "Enter a folder path." });
      return;
    }
    const location = pathOf(made.nodes, made.id);
    const previousLeaf = leafName(place.location);
    const nextLeaf = leafName(location);
    const title = place.title === "Portal" || (previousLeaf !== "" && place.title === previousLeaf) ? nextLeaf || place.title : place.title;
    const pages = withPage(state.pages, state.pageId, (current) => ({
      ...current,
      places: current.places.map((item) => (item.id === placeId ? { ...item, title, location, rootId: made.id, cwdId: made.id } : item)),
    }));
    const next = { ...persistedOf(state), pages, nodes: made.nodes };
    write(next);
    set({ pages, nodes: made.nodes, status: `Opened ${location}` });
  },
  addFile: (parentId, name) => {
    const trimmed = name.trim();
    if (!trimmed || !nodeById(get().nodes, parentId)) return;
    const node: FsNode = {
      id: uid("file"),
      parentId,
      name: uniqueName(get().nodes, parentId, trimmed),
      kind: "file",
      size: Math.max(128, trimmed.length * 120),
      mtime: Math.floor(Date.now() / 1000) - 60,
      text: "",
    };
    const nodes = addNode(get().nodes, node);
    const next = { ...persistedOf(get()), nodes };
    write(next);
    set({ nodes, status: `Added ${node.name}` });
  },
  addFolder: (parentId, name) => {
    const trimmed = name.trim();
    if (!trimmed || !nodeById(get().nodes, parentId)) return;
    const node: FsNode = {
      id: uid("dir"),
      parentId,
      name: uniqueName(get().nodes, parentId, trimmed),
      kind: "dir",
      size: 0,
      mtime: Math.floor(Date.now() / 1000),
    };
    const nodes = addNode(get().nodes, node);
    const next = { ...persistedOf(get()), nodes };
    write(next);
    set({ nodes, status: `Added ${node.name}` });
  },
  addRoot: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const node: FsNode = {
      id: uid("dir"),
      parentId: null,
      name: uniqueName(get().nodes, null, trimmed),
      kind: "dir",
      size: 0,
      mtime: Math.floor(Date.now() / 1000),
    };
    const nodes = addNode(get().nodes, node);
    const organizer = { ...get().organizer, watchIds: [...get().organizer.watchIds, node.id] };
    const next = { ...persistedOf(get()), nodes, organizer };
    write(next);
    set({ nodes, organizer });
  },
  toggleWatch: (id) => {
    const watchIds = get().organizer.watchIds.includes(id)
      ? get().organizer.watchIds.filter((watch) => watch !== id)
      : [...get().organizer.watchIds, id];
    const organizer = { ...get().organizer, watchIds };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer });
  },
  addDiskWatch: (path) => {
    const trimmed = path.trim();
    if (!trimmed || get().organizer.diskWatches.includes(trimmed)) return;
    const organizer = { ...get().organizer, diskWatches: [...get().organizer.diskWatches, trimmed] };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer });
    if (runningInWindowsApp() && organizer.auto) void watchFolders(organizer.diskWatches);
  },
  removeDiskWatch: (path) => {
    const organizer = { ...get().organizer, diskWatches: get().organizer.diskWatches.filter((item) => item !== path) };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer });
    if (runningInWindowsApp()) void watchFolders(organizer.diskWatches);
  },
  toggleSkipped: (id) => {
    const skippedIds = get().skippedIds.includes(id) ? get().skippedIds.filter((item) => item !== id) : [...get().skippedIds, id];
    set({ skippedIds });
  },
  patchOrganizer: (patch) => {
    const organizer = { ...get().organizer, ...patch };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer });
  },
  patchRule: (id, patch) => {
    const organizer = {
      ...get().organizer,
      rules: get().organizer.rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)),
    };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer });
  },
  addRule: () => {
    const rule: Rule = {
      id: uid("rule"),
      name: "Custom",
      enabled: true,
      exts: [],
      contains: "",
      regex: "",
      minMb: 0,
      olderDays: 0,
      dest: "{watch}/Sorted/{ext}",
    action: "move",
    };
    const organizer = { ...get().organizer, rules: [...get().organizer.rules, rule] };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer });
  },
  removeRule: (id) => {
    const organizer = { ...get().organizer, rules: get().organizer.rules.filter((rule) => rule.id !== id) };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer });
  },
  moveRule: (id, direction) => {
    const rules = [...get().organizer.rules];
    const index = rules.findIndex((rule) => rule.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= rules.length) return;
    const [rule] = rules.splice(index, 1);
    rules.splice(target, 0, rule);
    const organizer = { ...get().organizer, rules };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer });
  },
  preview: async () => {
    const now = Math.floor(Date.now() / 1000);
    const organizer = get().organizer;
    const parts = [previewArbor(get().nodes, organizer, now)];
    const diskWaiting = organizer.diskWatches.length > 0 && !runningInWindowsApp();
    if (runningInWindowsApp()) {
      if (organizer.auto) void watchFolders(organizer.diskWatches);
      for (const watch of organizer.diskWatches) {
        try {
          const scanned = await scanFolder(watch, organizer.recursive);
          parts.push(previewDisk(watch, scanned, organizer, now));
        } catch (err) {
          parts.push({
            moves: [],
            notes: [{ kind: "unmatched", name: watch, path: err instanceof Error ? err.message : "Could not read that folder." }],
            fresh: 0,
            excluded: 0,
            unmatched: 1,
            clashes: 0,
            settled: 0,
          });
        }
      }
    }
    const result = mergePreview(parts);
    set({
      previewMoves: result.moves,
      previewNotes: result.notes,
      skippedIds: [],
      status: previewStatus(result, diskWaiting),
    });
  },
  requestApply: () => {
    const moves = chosenMoves(get().previewMoves, get().skippedIds);
    if (moves.length === 0) {
      set({ status: "Nothing selected. Preview first." });
      return;
    }
    const page = get().pages.find((item) => item.id === get().pageId);
    const display = get().displays.find((item) => item.id === get().displayId);
    const conflicts = page && display ? deskConflicts(page.places, display, get().nodes, get().organizer) : [];
    if (conflicts.length > 0) {
      set({ status: conflicts[0].message });
      return;
    }
    set({ confirm: "apply" });
  },
  apply: async () => {
    const moves = chosenMoves(get().previewMoves, get().skippedIds);
    if (moves.length === 0) {
      set({ confirm: null, status: "Nothing selected." });
      return;
    }
    const virtual = moves.filter((move) => !move.diskFrom);
    const disk = moves.filter((move) => move.diskFrom && move.diskTo);
    let seq = 0;
    const applied = applyMoves(get().nodes, virtual, Math.floor(Date.now() / 1000), () => uid(`dir${seq++}`));
    const lines = applied.done.map((move) => `${move.action} ${move.fromPath} -> ${move.toPath} (${move.rule})`);
    const failures: string[] = [];
    const done = [...applied.done];
    if (disk.length > 0) {
      if (!runningInWindowsApp()) failures.push("Disk folders are organized when Canopy runs on Windows.");
      else {
        const results = await transferFiles(disk.map((move) => ({ from: move.diskFrom!, to: move.diskTo!, mode: move.action })));
        for (const result of results) {
          const move = disk.find((item) => item.diskFrom === result.from);
          if (!result.ok || !move) {
            failures.push(`${result.from}: ${result.error || "Did not land"}`);
            continue;
          }
          done.push(move);
          lines.push(`${move.action} ${move.fromPath} -> ${move.toPath} (${move.rule})`);
        }
      }
    }
    const copies = done.filter((move) => move.action === "copy").length;
    const shifts = done.length - copies;
    const summary = [`Moved ${shifts}`, copies ? `copied ${copies}` : "", failures.length ? `${failures.length} failed` : ""].filter(Boolean).join(" · ");
    const history = [
      ...get().organizer.history,
      { id: uid("run"), at: Date.now(), summary, lines: [...lines, ...failures.map((line) => `failed ${line}`)] },
    ].slice(-40);
    const organizer = { ...get().organizer, history };
    const next = { ...persistedOf(get()), nodes: applied.nodes, lastBatch: done, organizer };
    write(next);
    set({
      nodes: applied.nodes,
      organizer,
      lastBatch: done,
      previewMoves: [],
      previewNotes: [],
      skippedIds: [],
      confirm: null,
      status: summary,
    });
  },
  undo: async () => {
    const batch = get().lastBatch;
    if (batch.length === 0) return;
    const nodes = undoMoves(get().nodes, batch.filter((move) => !move.diskFrom));
    const disk = batch.filter((move) => move.diskFrom && move.diskTo);
    let failed = 0;
    if (disk.length > 0 && runningInWindowsApp()) {
      const results = await undoTransfers(disk.map((move) => ({ from: move.diskFrom!, to: move.diskTo!, mode: move.action })));
      failed = results.filter((item) => !item.ok).length;
    }
    const next = { ...persistedOf(get()), nodes, lastBatch: [] };
    write(next);
    set({ nodes, lastBatch: [], status: failed ? `Undid ${batch.length}. ${failed} disk undo failed.` : `Undid ${batch.length}` });
  },
  ask: (which) => set({ confirm: which, pendingImport: which === "import" ? get().pendingImport : null }),
  reset: () => {
    const next = fresh();
    write(next);
    const hide = next.startHidden ? next.displays.map((item) => item.id) : [];
    set({ ...next, previewMoves: [], previewNotes: [], skippedIds: [], status: "Sample desk restored", confirm: null, pendingImport: null, selectedId: null, hiddenDisplayIds: hide });
  },
  rollPlaces: (collapsed) => {
    const displayId = get().displayId;
    const pages = withPage(get().pages, get().pageId, (page) => ({
      ...page,
      places: page.places.map((place) => (place.displayId === displayId ? { ...place, collapsed } : place)),
    }));
    const next = { ...persistedOf(get()), pages };
    write(next);
    set({ pages, status: collapsed ? "Rolled up" : "Rolled down" });
  },
  exportSnapshot: () => JSON.stringify(persistedOf(get()), null, 2),
  stageImport: (raw) => {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isPersisted(parsed)) {
        set({ status: "That file is not a Canopy layout.", confirm: null, pendingImport: null });
        return;
      }
      set({ pendingImport: normalize(parsed), confirm: "import" });
    } catch {
      set({ status: "Could not read that layout.", confirm: null, pendingImport: null });
    }
  },
  commitImport: () => {
    const pending = get().pendingImport;
    if (!pending) {
      set({ confirm: null });
      return;
    }
    const pages = prunePins(pending.pages, pending.nodes);
    const next = { ...pending, pages };
    write(next);
    const hiddenDisplayIds = next.startHidden ? next.displays.map((item) => item.id) : [];
    set({
      ...next,
      hiddenDisplayIds,
      pendingImport: null,
      previewMoves: [],
      confirm: null,
      selectedId: null,
      status: "Layout imported",
      query: "",
    });
  },
  toggleHidden: () => {
    const id = get().displayId;
    const hidden = get().hiddenDisplayIds.includes(id);
    set({ hiddenDisplayIds: hidden ? get().hiddenDisplayIds.filter((item) => item !== id) : [...get().hiddenDisplayIds, id] });
  },
  setStartHidden: (on) => {
    const next = { ...persistedOf(get()), startHidden: on };
    write(next);
    set({ startHidden: on });
  },
  setAutoStart: (on) => {
    const next = { ...persistedOf(get()), autoStart: on };
    write(next);
    set({ autoStart: on });
  },
  setIconSize: (size) => {
    const next = { ...persistedOf(get()), iconSize: size };
    write(next);
    set({ iconSize: size });
  },
  setSearchWidget: (on) => {
    const next = { ...persistedOf(get()), searchWidget: on };
    write(next);
    set({ searchWidget: on });
  },
  setSearchAt: (x, y, persist = true) => {
    const searchAt = searchAtOf({ x, y });
    if (persist) write({ ...persistedOf(get()), searchAt });
    set({ searchAt });
  },
  setFrame: (patch, persist = true) => {
    const frame = frameOf({ ...get().frame, ...patch });
    if (persist) write({ ...persistedOf(get()), frame });
    set({ frame });
  },
  setKeysOn: (on) => {
    const next = { ...persistedOf(get()), keysOn: on };
    write(next);
    set({ keysOn: on });
  },
  toggleArbor: () => set({ arborOpen: !get().arborOpen }),
  toggleSnap: () => {
    const snapOn = !get().snap;
    const next = { ...persistedOf(get()), snap: snapOn };
    write(next);
    set({ snap: snapOn });
  },
  select: (id) => set({ selectedId: id }),
  setQuery: (query) => set({ query }),
  setDropTarget: (id) => set({ dropTargetId: id }),
  dropOnPlace: (fileId, placeId) => {
    const state = get();
    const file = nodeById(state.nodes, fileId);
    const page = state.pages.find((item) => item.id === state.pageId);
    const place = page?.places.find((item) => item.id === placeId);
    if (!file || !place) return;
    if (place.kind === "shelf") {
      get().pinNode(fileId);
      return;
    }
    const parentId = place.cwdId ?? place.rootId;
    if (!parentId || file.parentId === parentId) return;
    const nodes = moveNode(state.nodes, fileId, parentId);
    const pages = prunePins(state.pages, nodes);
    const next = { ...persistedOf(state), nodes, pages };
    write(next);
    set({ nodes, pages, status: `Moved ${file.name}` });
  },
  tickAuto: () => {
    if (!get().organizer.auto) return;
    void get().preview();
  },
}));
