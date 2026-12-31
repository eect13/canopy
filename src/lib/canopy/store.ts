import { create } from "zustand";
import { applyFolderStructure, applyMoves, chosenMoves, mergePreview, previewDisk, previewOrganizer, undoMoves, type FolderStructureMode } from "./organizer.ts";
import { deskConflicts } from "./conflicts.ts";
import { alignWithNeighbors, clampPlaceToDisplay, DISPLAY_PRESETS, newPlace, seedDisplays, separate, snap } from "./layout.ts";
import { seedNodes, seedOrganizer, seedPages } from "./seed.ts";
import {
  broadcastStateSync,
  closeDesktopPanels,
  createDiskFile,
  createDiskFolder,
  getWindowsFolders,
  listDesktopEntries,
  listMonitors,
  loadWorkspaceFile,
  pasteDiskEntries,
  recycleDiskEntries,
  renameDiskEntry,
  runningInWindowsApp,
  saveWorkspaceFile,
  scanFolder,
  setMinimizeToTray as invokeMinimizeToTray,
  setPeekHotkey as invokePeekHotkey,
  setWindowsDesktopIconsHidden as invokeHideWindowsIcons,
  syncDesktopBoards,
  transferFiles,
  undoTransfers,
  watchFolders,
} from "./windows.ts";
import { guessAppStyle } from "./appsCatalog.ts";
import { isDiskPath, joinDisk, parentDiskPath } from "./paths.ts";
import { isRecycleBinTarget, RECYCLE_BIN_TARGET } from "./recycleBin.ts";
import { effectiveSortDir, nextSortChoice, sortArrow, sortLabel } from "./sort.ts";
import { blurPresetToPx, isTint, pxToBlurPreset, pxToRadiusPreset, radiusPresetToPx } from "./tints.ts";
import type {
  AlignGuide,
  Appearance,
  AppShortcut,
  DesktopEntry,
  DiskSelection,
  Display,
  DisplayPresetId,
  Frame,
  FsNode,
  IconSize,
  LayoutSnapshot,
  NodeId,
  Organizer,
  Page,
  PanelTab,
  PeekHotkey,
  Place,
  PlannedMove,
  PreviewNote,
  RecycleBinSortPos,
  Rule,
  RunRecord,
  ShelfItem,
  SnapGridSize,
  SortDir,
  SortKey,
  Wallpaper,
  WorkspaceProfile,
} from "./types.ts";
import { addNode, ensurePath, moveNode, nodeById, pathOf, uniqueName } from "./vfs.ts";

const KEY = "canopy.workspace.v7";
const SESSION_KEY = "canopy.session.v1";
const MAX_UNDO_STACK = 10;
const MAX_SNAPSHOTS = 20;
const MAX_PROFILES = 20;

let deletedPlaceTimer: ReturnType<typeof setTimeout> | null = null;

function clearDeletedPlaceTimer() {
  if (deletedPlaceTimer !== null) {
    clearTimeout(deletedPlaceTimer);
    deletedPlaceTimer = null;
  }
}

export const DEFAULT_FRAME: Frame = { x: 16, y: 376, w: 720, h: 368, maximized: false };
export const DEFAULT_SEARCH_AT = { x: 28, y: 16 };
export const DEFAULT_APPEARANCE: Appearance = {
  opacity: 62,
  blur: "frosted",
  blurPx: 16,
  radius: "rounded",
  radiusPx: 10,
  headerStyle: "subtle",
  defaultTint: "none",
  customTintColor: "",
  tintStrength: 24,
  borderStyle: "hairline",
  shadow: "soft",
  titleAlign: "left",
  titleSize: "normal",
  gridDensity: "balanced",
  labelSize: "md",
  labelLines: 2,
  labelShadow: true,
  accentColor: "lime",
  iconTheme: "windows",
  chameleon: false,
  chameleonIdle: 28,
  liveWallpaperBlur: true,
};

export const PEEK_HOTKEYS: PeekHotkey[] = ["Alt+Shift+Space", "Ctrl+Alt+Space", "Alt+Space", "Off"];

export type Persisted = {
  pages: Page[];
  pageId: string;
  displays: Display[];
  displayId: string;
  wallpaper: Wallpaper;
  customWallpaper: string;
  appearance: Appearance;
  privacyMode: boolean;
  desktopPanelsEnabled: boolean;
  hideWindowsDesktopIcons: boolean;
  hideDesktopDuplicateShortcuts: boolean;
  windowsBootstrapped: boolean;
  peekHotkey: PeekHotkey;
  snapshots: LayoutSnapshot[];
  profiles: WorkspaceProfile[];
  activeProfileId: string | null;
  nodes: FsNode[];
  organizer: Organizer;
  snap: boolean;
  snapGridSize: SnapGridSize;
  lockLayout: boolean;
  performanceMode: boolean;
  doubleClickHide: boolean;
  singleClickOpen: boolean;
  doubleClickRollUp: boolean;
  hoverPeekRolledUp: boolean;
  recycleBinSortPos: RecycleBinSortPos;
  startHidden: boolean;
  autoStart: boolean;
  preferAdminMode: boolean;
  minimizeToTray: boolean;
  keysOn: boolean;
  iconSize: IconSize;
  searchWidget: boolean;
  searchAt: { x: number; y: number };
  showRecycleBin: boolean;
  recycleBinAt: { x: number; y: number } | null;
  hasSeenTutorial: boolean;
  hasDismissedAutoSortGuide: boolean;
  frame: Frame;
  lastBatch: PlannedMove[];
  undoStack: PlannedMove[][];
};

type CanopyState = Persisted & {
  hiddenDisplayIds: string[];
  peekMode: boolean;
  diskVersion: number;
  selectedId: NodeId | null;
  selectedDisk: DiskSelection | null;
  highlightedPlaceId: string | null;
  dropTargetId: string | null;
  alignGuides: AlignGuide[];
  mergeTargetId: string | null;
  diskClipboard: { mode: "cut" | "copy"; paths: string[] } | null;
  lastDeletedPlace: { pageId: string; place: Place; index: number } | null;
  previewMoves: PlannedMove[];
  previewNotes: PreviewNote[];
  previewSummary: string;
  skippedIds: string[];
  status: string;
  confirm: "apply" | "reset" | "import" | null;
  pendingImport: Persisted | null;
  query: string;
  hydrate: () => void;
  hydrateAsync: (options?: { fileOnly?: boolean }) => Promise<boolean>;
  setPage: (id: string) => void;
  setDisplay: (id: string) => void;
  addDisplay: () => void;
  renameDisplay: (id: string, name: string) => void;
  resizeDisplay: (id: string, width: number, height: number) => void;
  updateDisplayPosition: (id: string, x: number, y: number) => void;
  setPrimaryDisplay: (id: string) => void;
  applyDisplayPreset: (presetId: DisplayPresetId) => void;
  movePlaceToDisplay: (placeId: string, targetDisplayId: string) => void;
  removeDisplay: (id: string) => void;
  detectWindowsMonitors: () => Promise<boolean>;
  setWallpaper: (wallpaper: Wallpaper) => void;
  setCustomWallpaper: (dataUrl: string) => void;
  addPage: () => void;
  renamePage: (id: string, name: string) => void;
  removePage: (id: string) => void;
  addPlace: (kind: Place["kind"], at?: { x: number; y: number; w?: number; h?: number }, targetDisplayId?: string) => void;
  addTabbedPlace: (at?: { x: number; y: number; w?: number; h?: number }, targetDisplayId?: string) => void;
  addAppToPlace: (placeId: string, app: Omit<AppShortcut, "id">) => void;
  batchAddAppsToPlace: (placeId: string, apps: Array<Omit<AppShortcut, "id">>) => void;
  removeAppFromPlace: (placeId: string, appId: string) => void;
  batchRemoveAppsFromPlace: (placeId: string, appIds: string[]) => void;
  reorderAppsInPlace: (placeId: string, fromAppId: string, toAppId: string) => void;
  moveAppBetweenPlaces: (fromPlaceId: string, appId: string, toPlaceId: string) => void;
  addPanelTab: (placeId: string, title: string, location: string, kind?: Place["kind"]) => void;
  removePanelTab: (placeId: string, tabId: string) => void;
  selectPanelTab: (placeId: string, tabId: string) => void;
  mergePlacesIntoTabs: (sourceId: string, targetId: string) => void;
  detachPanelTab: (placeId: string, tabId: string, at?: { x: number; y: number }) => void;
  setAlignGuides: (guides: AlignGuide[]) => void;
  setMergeTarget: (id: string | null) => void;
  setPeekHotkey: (hotkey: PeekHotkey) => Promise<void>;
  patchAppearance: (patch: Partial<Appearance>) => void;
  applyAppearanceTheme: (patch: Partial<Appearance>, label?: string) => void;
  resetAppearance: () => void;
  applyTintToAllPlaces: () => void;
  toggleLockLayout: () => void;
  setLockLayout: (locked: boolean) => void;
  togglePrivacy: () => void;
  togglePeek: () => void;
  setPeek: (on: boolean) => void;
  setDesktopPanelsEnabled: (on: boolean) => void;
  setHideWindowsDesktopIcons: (hidden: boolean) => Promise<void>;
  setHideDesktopDuplicateShortcuts: (on: boolean) => void;
  applyWidgetBounds: (placeId: string, bounds: { x: number; y: number; w: number; h: number }) => void;
  bootstrapWindowsDesktop: (force?: boolean) => Promise<boolean>;
  rescanDesktopShortcuts: () => Promise<number>;
  syncLiveDesktopShortcuts: () => Promise<void>;
  syncWindowsOverlay: () => Promise<number>;
  saveSnapshot: (name?: string) => void;
  restoreSnapshot: (snapshotId: string) => void;
  deleteSnapshot: (snapshotId: string) => void;
  saveProfile: (name?: string) => void;
  updateActiveProfile: () => void;
  switchProfile: (profileId: string) => void;
  renameProfile: (profileId: string, name: string) => void;
  deleteProfile: (profileId: string) => void;
  moveRecycleBinToFence: (placeId: string) => void;
  restoreRecycleBinToDesktop: (fromPlaceId?: string) => void;
  updatePlace: (id: string, patch: Partial<Place>, persist?: boolean) => void;
  setPlaceSort: (id: string, sort: SortKey, dir?: SortDir) => void;
  sortDisplayPlaces: (targetDisplayId: string, sort: SortKey, dir?: SortDir) => void;
  reorderDiskEntriesInPlace: (placeId: string, locationKey: string, orderedNames: string[]) => void;
  movePlace: (id: string, x: number, y: number, persist?: boolean) => void;
  resizePlace: (id: string, w: number, h: number, persist?: boolean) => void;
  removePlace: (id: string) => void;
  undoRemovePlace: () => void;
  duplicatePlace: (id: string) => void;
  highlightPlace: (id: string | null) => void;
  addNote: (placeId: string) => void;
  writeNote: (placeId: string, itemId: string, body: string) => void;
  pinNode: (nodeId: NodeId) => void;
  pinDiskItem: (item: { path: string; name: string; kind: "file" | "dir" }) => void;
  removeItem: (placeId: string, itemId: string) => void;
  setCwd: (placeId: string, cwdId: NodeId) => void;
  setLocation: (placeId: string, raw: string) => void;
  addFile: (parentId: NodeId, name: string) => void;
  addFolder: (parentId: NodeId, name: string) => void;
  batchRemoveVirtualNodes: (ids: NodeId[]) => void;
  renameVirtualNode: (id: NodeId, newName: string) => void;
  createDiskSubfolder: (parentPath: string, name: string) => Promise<void>;
  createDiskFileEntry: (parentPath: string, name: string) => Promise<void>;
  renameDiskItem: (path: string, newName: string) => Promise<void>;
  recycleDiskPaths: (paths: string[]) => Promise<boolean>;
  setDiskClipboard: (clip: { mode: "cut" | "copy"; paths: string[] } | null) => void;
  pasteDiskClipboard: (destDir: string) => Promise<void>;
  moveDiskEntryToFolder: (fromPath: string, toDir: string) => Promise<void>;
  moveDiskFileToFolder: (fromPath: string, toDir: string) => Promise<void>;
  connectWindowsFolders: () => Promise<void>;
  handleOsDrop: (paths: string[], placeId: string) => Promise<void>;
  addRoot: (name: string) => void;
  toggleWatch: (id: NodeId) => void;
  addDiskWatch: (path: string) => void;
  removeDiskWatch: (path: string) => void;
  toggleSkipped: (id: string) => void;
  setAllMovesSelected: (selected: boolean) => void;
  setRuleMovesSelected: (ruleName: string, selected: boolean) => void;
  setAllRulesEnabled: (enabled: boolean) => void;
  applyStructureToAllRules: (mode: FolderStructureMode) => void;
  patchOrganizer: (patch: Partial<Organizer>) => void;
  patchRule: (id: string, patch: Partial<Rule>) => void;
  addRule: () => string;
  duplicateRule: (id: string) => string | null;
  moveRuleToTop: (id: string) => void;
  removeRule: (id: string) => void;
  moveRule: (id: string, direction: -1 | 1) => void;
  preview: () => Promise<void>;
  requestApply: () => void;
  apply: () => Promise<void>;
  undo: () => Promise<void>;
  ask: (which: "apply" | "reset" | "import" | null) => void;
  reset: () => void;
  rollPlaces: (collapsed: boolean, targetDisplayId?: string) => void;
  exportSnapshot: () => string;
  stageImport: (raw: string) => void;
  commitImport: () => void;
  toggleHidden: (targetDisplayId?: string) => void;
  bumpDisk: () => void;
  toggleSnap: () => void;
  setSnapGridSize: (size: SnapGridSize) => void;
  setPerformanceMode: (on: boolean) => void;
  setDoubleClickHide: (on: boolean) => void;
  setSingleClickOpen: (on: boolean) => void;
  setDoubleClickRollUp: (on: boolean) => void;
  setHoverPeekRolledUp: (on: boolean) => void;
  setRecycleBinSortPos: (pos: RecycleBinSortPos) => void;
  setStartHidden: (on: boolean) => void;
  setAutoStart: (on: boolean) => void;
  setPreferAdminMode: (on: boolean) => void;
  setMinimizeToTray: (on: boolean) => void;
  setIconSize: (size: IconSize) => void;
  setSearchWidget: (on: boolean) => void;
  setSearchAt: (x: number, y: number, persist?: boolean) => void;
  setShowRecycleBin: (on: boolean) => void;
  setRecycleBinAt: (pos: { x: number; y: number } | null, persist?: boolean) => void;
  setHasSeenTutorial: (seen: boolean) => void;
  setAutoSortGuideDismissed: (done: boolean) => void;
  setFrame: (patch: Partial<Frame>, persist?: boolean) => void;
  setKeysOn: (on: boolean) => void;
  select: (id: NodeId | null) => void;
  selectDisk: (item: DiskSelection | null) => void;
  setQuery: (query: string) => void;
  setDropTarget: (id: string | null) => void;
  dropOnPlace: (fileId: NodeId, placeId: string) => void;
  runAutoApply: () => Promise<number>;
};

function leafName(path: string): string {
  const parts = path.trim().replace(/[\\/]+$/, "").split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? "";
}

function normPath(p: string): string {
  return p.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

export function reconcileDesktopShortcuts(
  places: Place[],
  desktopEntries: DesktopEntry[],
  desktopRoots: string[],
  options?: { pruneOnly?: boolean },
): { places: Place[]; added: number; removed: number; changed: boolean } {
  const rootsNorm = desktopRoots.map(normPath).filter(Boolean);
  const validShortcuts = desktopEntries.filter(
    (e) => e.kind === "shortcut" || (e.kind === "file" && e.name.toLowerCase().endsWith(".exe")),
  );
  const validPathSet = new Set(validShortcuts.map((e) => normPath(e.path)));

  const isDirectlyOnDesktopRoot = (target: string): boolean => {
    const n = normPath(target);
    if (!n || rootsNorm.length === 0) return false;
    return rootsNorm.some((root) => {
      if (!n.startsWith(root + "/")) return false;
      const rest = n.slice(root.length + 1);
      return rest.length > 0 && !rest.includes("/");
    });
  };

  let removed = 0;
  let nextPlaces = places.map((place) => {
    if (place.kind !== "apps" || !place.apps?.length) return place;
    const filtered = place.apps.filter((app) => {
      if (isDirectlyOnDesktopRoot(app.target) && !validPathSet.has(normPath(app.target))) {
        removed += 1;
        return false;
      }
      return true;
    });
    if (filtered.length === place.apps.length) return place;
    return { ...place, apps: filtered };
  });

  if (options?.pruneOnly) {
    return { places: nextPlaces, added: 0, removed, changed: removed > 0 };
  }

  const existingTargets = new Set(
    nextPlaces
      .filter((p) => p.kind === "apps")
      .flatMap((p) => (p.apps ?? []).map((a) => normPath(a.target))),
  );

  const toAdd: AppShortcut[] = [];
  for (const s of validShortcuts) {
    const key = normPath(s.path);
    if (!key || existingTargets.has(key)) continue;
    existingTargets.add(key);
    const style = guessAppStyle(s.name, s.path);
    toAdd.push({ id: uid("app"), name: s.name, target: s.path, glyph: style.glyph, color: style.color });
  }

  let added = 0;
  if (toAdd.length > 0) {
    const targetFence = nextPlaces.find((p) => p.kind === "apps");
    if (targetFence) {
      added = toAdd.length;
      const targetId = targetFence.id;
      nextPlaces = nextPlaces.map((p) =>
        p.id === targetId ? { ...p, apps: [...(p.apps ?? []), ...toAdd] } : p,
      );
    }
  }

  return { places: nextPlaces, added, removed, changed: added > 0 || removed > 0 };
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
    wallpaper: "photo",
    customWallpaper: "",
    appearance: DEFAULT_APPEARANCE,
    privacyMode: false,
    desktopPanelsEnabled: true,
    hideWindowsDesktopIcons: true,
    hideDesktopDuplicateShortcuts: false,
    windowsBootstrapped: false,
    peekHotkey: "Alt+Shift+Space",
    snapshots: [],
    profiles: [],
    activeProfileId: null,
    nodes: seedNodes(),
    organizer: seedOrganizer(),
    snap: true,
    snapGridSize: 16,
    lockLayout: false,
    performanceMode: false,
    doubleClickHide: true,
    singleClickOpen: false,
    doubleClickRollUp: true,
    hoverPeekRolledUp: true,
    recycleBinSortPos: "first",
    startHidden: false,
    autoStart: false,
    preferAdminMode: false,
    minimizeToTray: true,
    keysOn: false,
    iconSize: "medium",
    searchWidget: false,
    searchAt: DEFAULT_SEARCH_AT,
    showRecycleBin: true,
    recycleBinAt: null,
    hasSeenTutorial: false,
    hasDismissedAutoSortGuide: false,
    frame: DEFAULT_FRAME,
    lastBatch: [],
    undoStack: [],
  };
}

function isPersisted(value: unknown): value is Persisted {
  if (!value || typeof value !== "object") return false;
  const data = value as Persisted;
  return Array.isArray(data.pages) && data.pages.length > 0 && Array.isArray(data.nodes) && !!data.organizer;
}

function cleanDisplayName(raw: unknown, index: number, total: number): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed || /^(?:\\\\\.\\)?DISPLAY\d+$/i.test(trimmed)) {
    return total <= 1 ? "Primary Display" : `Display ${index + 1}`;
  }
  return trimmed;
}

function normalizeDisplays(displays: Display[]): Display[] {
  const source = displays.length > 0 ? displays : seedDisplays();
  let nextX = 0;
  const out: Display[] = source.map((d, index) => {
    const width = Math.min(16384, Math.max(640, Math.round(Number(d.width) || 1440)));
    const height = Math.min(8640, Math.max(480, Math.round(Number(d.height) || 900)));
    const hasX = typeof d.x === "number" && Number.isFinite(d.x);
    const hasY = typeof d.y === "number" && Number.isFinite(d.y);
    const x = hasX ? Math.round(d.x as number) : nextX;
    const y = hasY ? Math.round(d.y as number) : 0;
    nextX = Math.max(nextX, x + width);
    return {
      id: typeof d.id === "string" && d.id.trim() ? d.id : `display-${index + 1}`,
      name: cleanDisplayName(d.name, index, source.length),
      width,
      height,
      x,
      y,
      primary: d.primary === true,
      scale: typeof d.scale === "number" && Number.isFinite(d.scale) && d.scale > 0 ? d.scale : 1,
    };
  });
  if (!out.some((d) => d.primary)) {
    out[0] = { ...out[0], primary: true };
  }
  return out;
}

function normalizePeekHotkey(value: unknown): PeekHotkey {
  return value === "Alt+Shift+Space" || value === "Ctrl+Alt+Space" || value === "Alt+Space" || value === "Off"
    ? value
    : "Alt+Shift+Space";
}

function normalizeApps(value: unknown): AppShortcut[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((a): a is AppShortcut => !!a && typeof a === "object" && typeof a.id === "string" && typeof a.name === "string")
    .map((a) => ({
      id: a.id,
      name: a.name,
      target: typeof a.target === "string" ? a.target : "",
      glyph: a.glyph || "sparkles",
      color: a.color || "lime",
    }));
}

function snapshotPlaceAsTab(place: Place): PanelTab {
  return {
    id: uid("tab"),
    title: place.title || leafName(place.location) || (place.kind === "apps" ? "Apps" : place.kind === "shelf" ? "Pinboard" : "Folder"),
    kind: place.kind,
    location: place.location,
    rootId: place.rootId,
    cwdId: place.cwdId,
    items: place.items,
    apps: place.apps,
  };
}

function syncActiveTabIntoTabs(place: Place): PanelTab[] {
  const tabs = place.tabs ?? [];
  if (tabs.length === 0) return [];
  return tabs.map((tab) =>
    tab.id === place.activeTabId
      ? {
          ...tab,
          kind: tab.kind ?? place.kind,
          location: place.location,
          rootId: place.rootId,
          cwdId: place.cwdId,
          items: place.items,
          apps: place.apps,
        }
      : tab,
  );
}

function maybeSyncOverlay(get: () => CanopyState) {
  if (runningInWindowsApp() && get().desktopPanelsEnabled) {
    void get().syncWindowsOverlay();
  }
}

let lastWatchedKey = "";
async function syncAllWatchedFolders(diskWatches: string[], autoOrganizer: boolean) {
  if (!runningInWindowsApp()) return;
  const folders = await getWindowsFolders();
  const paths = Array.from(
    new Set(
      [folders?.desktop ?? "", "C:\\Users\\Public\\Desktop", ...(autoOrganizer ? diskWatches : [])].filter(Boolean),
    ),
  );
  const key = [...paths].sort().join("\n").toLowerCase();
  if (key === lastWatchedKey) return;
  lastWatchedKey = key;
  void watchFolders(paths);
}

function displaySummaryOf(displays: Display[]): string {
  return displays.map((d) => `${d.width}×${d.height}`).join(" + ");
}

function searchAtOf(value: unknown): { x: number; y: number } {
  const point = value as { x?: unknown; y?: unknown } | null | undefined;
  const x = Number(point?.x);
  const y = Number(point?.y);
  return {
    x: Number.isFinite(x) ? Math.min(16384, Math.max(0, x)) : DEFAULT_SEARCH_AT.x,
    y: Number.isFinite(y) ? Math.min(8640, Math.max(0, y)) : DEFAULT_SEARCH_AT.y,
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

export function normalizePersisted(data: Partial<Persisted> & { pages: Page[]; nodes: FsNode[]; organizer: Organizer }): Persisted {
  const displays = normalizeDisplays(data.displays?.length ? data.displays : seedDisplays());
  const displayId = data.displayId && displays.some((item) => item.id === data.displayId) ? data.displayId : displays[0].id;
  const iconSize = data.iconSize === "small" || data.iconSize === "large" ? data.iconSize : "medium";
  const rawStack = Array.isArray(data.undoStack)
    ? data.undoStack.filter((batch): batch is PlannedMove[] => Array.isArray(batch) && batch.length > 0).slice(-MAX_UNDO_STACK)
    : [];
  const legacyBatch = Array.isArray(data.lastBatch) && data.lastBatch.length > 0 ? data.lastBatch : [];
  const undoStack = rawStack.length > 0 ? rawStack : legacyBatch.length > 0 ? [legacyBatch] : [];
  const lastBatch = undoStack.at(-1) ?? [];
  return {
    pages: data.pages.map((page) => ({
      ...page,
      places: page.places.map((place) => ({
        ...place,
        displayId: place.displayId && displays.some((d) => d.id === place.displayId) ? place.displayId : displays[0].id,
        order: place.order && typeof place.order === "object" ? place.order : {},
        sort: place.sort === "custom" || place.sort === "type" || place.sort === "size" || place.sort === "modified" ? place.sort : "name",
        sortDir: place.sortDir === "asc" || place.sortDir === "desc" ? place.sortDir : undefined,
        tint: isTint(place.tint) ? place.tint : "none",
        location: typeof place.location === "string" ? place.location : "",
        excludeFromQuickHide: place.excludeFromQuickHide === true,
        opacity:
          typeof place.opacity === "number" && Number.isFinite(place.opacity)
            ? Math.min(100, Math.max(0, Math.round(place.opacity)))
            : undefined,
        blurPx:
          typeof place.blurPx === "number" && Number.isFinite(place.blurPx)
            ? Math.min(40, Math.max(0, Math.round(place.blurPx)))
            : undefined,
        borderStyle:
          place.borderStyle === "none" ||
          place.borderStyle === "hairline" ||
          place.borderStyle === "crisp" ||
          place.borderStyle === "accent"
            ? place.borderStyle
            : undefined,
        customTint:
          typeof place.customTint === "string"
            ? place.customTint.trim() === ""
              ? ""
              : /^#[0-9a-fA-F]{6}$/.test(place.customTint.trim())
                ? place.customTint.trim()
                : undefined
            : undefined,
        items: (Array.isArray(place.items) ? place.items : []).filter(
          (item) => !(item.type === "note" && item.body === "Notes stay on the shelf."),
        ),
        tabs: Array.isArray(place.tabs)
          ? place.tabs
              .filter((t): t is PanelTab => !!t && typeof t === "object" && typeof t.id === "string")
              .map((t) => ({
                id: t.id,
                title: typeof t.title === "string" && t.title.trim() ? t.title : "Tab",
                kind: t.kind === "apps" || t.kind === "shelf" || t.kind === "portal" ? t.kind : "portal",
                location: typeof t.location === "string" ? t.location : "",
                rootId: t.rootId ?? null,
                cwdId: t.cwdId ?? null,
                items: Array.isArray(t.items) ? t.items : undefined,
                apps: t.kind === "apps" || Array.isArray(t.apps) ? normalizeApps(t.apps) : undefined,
              }))
          : undefined,
        activeTabId: typeof place.activeTabId === "string" ? place.activeTabId : null,
        apps: Array.isArray(place.apps)
          ? normalizeApps(place.apps)
          : place.kind === "apps"
            ? []
            : undefined,
      })),
    })),
    pageId: data.pageId ?? data.pages[0]?.id ?? "page-home",
    displays,
    displayId,
    wallpaper: data.wallpaper === "plain" ? "plain" : "photo",
    customWallpaper: typeof data.customWallpaper === "string" ? data.customWallpaper : "",
    appearance: (() => {
      const blur: Appearance["blur"] =
        data.appearance?.blur === "none" ||
        data.appearance?.blur === "subtle" ||
        data.appearance?.blur === "frosted" ||
        data.appearance?.blur === "heavy"
          ? data.appearance.blur
          : DEFAULT_APPEARANCE.blur;
      const radius: Appearance["radius"] =
        data.appearance?.radius === "sharp" ||
        data.appearance?.radius === "rounded" ||
        data.appearance?.radius === "soft" ||
        data.appearance?.radius === "pill"
          ? data.appearance.radius
          : DEFAULT_APPEARANCE.radius;
      return {
        opacity:
          typeof data.appearance?.opacity === "number" && Number.isFinite(data.appearance.opacity)
            ? Math.min(100, Math.max(0, Math.round(data.appearance.opacity)))
            : DEFAULT_APPEARANCE.opacity,
        blur,
        blurPx:
          typeof data.appearance?.blurPx === "number" && Number.isFinite(data.appearance.blurPx)
            ? Math.min(40, Math.max(0, Math.round(data.appearance.blurPx)))
            : blurPresetToPx(blur),
        radius,
        radiusPx:
          typeof data.appearance?.radiusPx === "number" && Number.isFinite(data.appearance.radiusPx)
            ? Math.min(28, Math.max(0, Math.round(data.appearance.radiusPx)))
            : radiusPresetToPx(radius),
        headerStyle:
          data.appearance?.headerStyle === "subtle" ||
          data.appearance?.headerStyle === "filled" ||
          data.appearance?.headerStyle === "autohide" ||
          data.appearance?.headerStyle === "minimal"
            ? data.appearance.headerStyle
            : DEFAULT_APPEARANCE.headerStyle,
        defaultTint: isTint(data.appearance?.defaultTint) ? data.appearance.defaultTint : DEFAULT_APPEARANCE.defaultTint,
        customTintColor:
          typeof data.appearance?.customTintColor === "string" && /^#[0-9a-fA-F]{6}$/.test(data.appearance.customTintColor.trim())
            ? data.appearance.customTintColor.trim()
            : DEFAULT_APPEARANCE.customTintColor,
        tintStrength:
          typeof data.appearance?.tintStrength === "number" && Number.isFinite(data.appearance.tintStrength)
            ? Math.min(80, Math.max(0, Math.round(data.appearance.tintStrength)))
            : DEFAULT_APPEARANCE.tintStrength,
        borderStyle:
          data.appearance?.borderStyle === "none" ||
          data.appearance?.borderStyle === "hairline" ||
          data.appearance?.borderStyle === "crisp" ||
          data.appearance?.borderStyle === "accent"
            ? data.appearance.borderStyle
            : DEFAULT_APPEARANCE.borderStyle,
        shadow:
          data.appearance?.shadow === "none" || data.appearance?.shadow === "soft" || data.appearance?.shadow === "deep"
            ? data.appearance.shadow
            : DEFAULT_APPEARANCE.shadow,
        titleAlign:
          data.appearance?.titleAlign === "center" || data.appearance?.titleAlign === "right"
            ? data.appearance.titleAlign
            : "left",
        titleSize:
          data.appearance?.titleSize === "compact" || data.appearance?.titleSize === "large"
            ? data.appearance.titleSize
            : "normal",
        gridDensity:
          data.appearance?.gridDensity === "compact" || data.appearance?.gridDensity === "airy"
            ? data.appearance.gridDensity
            : "balanced",
        labelSize:
          data.appearance?.labelSize === "sm" || data.appearance?.labelSize === "lg"
            ? data.appearance.labelSize
            : "md",
        labelLines: data.appearance?.labelLines === 1 ? 1 : 2,
        labelShadow: data.appearance?.labelShadow !== false,
        accentColor:
          data.appearance?.accentColor === "sky" ||
          data.appearance?.accentColor === "amber" ||
          data.appearance?.accentColor === "rose" ||
          data.appearance?.accentColor === "violet" ||
          data.appearance?.accentColor === "emerald" ||
          data.appearance?.accentColor === "mono"
            ? data.appearance.accentColor
            : "lime",
        iconTheme: data.appearance?.iconTheme === "canopy" ? "canopy" : "windows",
        chameleon: data.appearance?.chameleon === true,
        chameleonIdle:
          typeof data.appearance?.chameleonIdle === "number" && Number.isFinite(data.appearance.chameleonIdle)
            ? Math.min(80, Math.max(0, Math.round(data.appearance.chameleonIdle)))
            : DEFAULT_APPEARANCE.chameleonIdle,
        liveWallpaperBlur: data.appearance?.liveWallpaperBlur !== false,
      };
    })(),
    privacyMode: data.privacyMode === true,
    desktopPanelsEnabled: data.desktopPanelsEnabled !== false,
    hideWindowsDesktopIcons: data.hideWindowsDesktopIcons !== false,
    hideDesktopDuplicateShortcuts: data.hideDesktopDuplicateShortcuts === true,
    windowsBootstrapped: data.windowsBootstrapped === true,
    peekHotkey: normalizePeekHotkey(data.peekHotkey),
    snapshots: Array.isArray(data.snapshots)
      ? data.snapshots
          .filter((s): s is LayoutSnapshot => !!s && typeof s === "object" && typeof s.id === "string" && typeof s.data === "string")
          .slice(-MAX_SNAPSHOTS)
      : [],
    profiles: Array.isArray(data.profiles)
      ? data.profiles
          .filter((p): p is WorkspaceProfile => !!p && typeof p === "object" && typeof p.id === "string" && typeof p.name === "string" && typeof p.data === "string")
          .slice(-MAX_PROFILES)
          .map((p) => ({
            ...p,
            displaySummary: typeof p.displaySummary === "string" && p.displaySummary.trim() ? p.displaySummary : undefined,
          }))
      : [],
    activeProfileId: typeof data.activeProfileId === "string" ? data.activeProfileId : null,
    nodes: data.nodes,
    organizer: {
      ...data.organizer,
      watchIds: Array.isArray(data.organizer.watchIds) ? data.organizer.watchIds : [],
      diskWatches: Array.isArray(data.organizer.diskWatches)
        ? data.organizer.diskWatches.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
        : [],
      recursive: data.organizer.recursive === true,
      auto: data.organizer.auto === true,
      autoApply: data.organizer.autoApply === true,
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
    snap: data.snap !== false,
    snapGridSize: data.snapGridSize === 8 || data.snapGridSize === 24 ? data.snapGridSize : 16,
    lockLayout: data.lockLayout === true,
    performanceMode: data.performanceMode === true,
    doubleClickHide: data.doubleClickHide !== false,
    singleClickOpen: data.singleClickOpen === true,
    doubleClickRollUp: data.doubleClickRollUp !== false,
    hoverPeekRolledUp: data.hoverPeekRolledUp !== false,
    recycleBinSortPos:
      data.recycleBinSortPos === "last" || data.recycleBinSortPos === "normal" ? data.recycleBinSortPos : "first",
    startHidden: data.startHidden === true,
    autoStart: data.autoStart === true,
    preferAdminMode: data.preferAdminMode === true,
    minimizeToTray: data.minimizeToTray !== false,
    keysOn: data.keysOn === true,
    iconSize,
    searchWidget: data.searchWidget === true,
    searchAt: searchAtOf(data.searchAt),
    showRecycleBin: data.showRecycleBin !== false,
    recycleBinAt:
      data.recycleBinAt &&
      typeof data.recycleBinAt.x === "number" &&
      Number.isFinite(data.recycleBinAt.x) &&
      typeof data.recycleBinAt.y === "number" &&
      Number.isFinite(data.recycleBinAt.y)
        ? { x: Math.max(0, Math.round(data.recycleBinAt.x)), y: Math.max(0, Math.round(data.recycleBinAt.y)) }
        : null,
    hasSeenTutorial: data.hasSeenTutorial === true,
    hasDismissedAutoSortGuide: data.hasDismissedAutoSortGuide === true,
    frame: frameOf(data.frame),
    lastBatch,
    undoStack,
  };
}

function normalize(data: Persisted): Persisted {
  return normalizePersisted(data);
}

function readSession(): { hiddenDisplayIds: string[]; peekMode: boolean } | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { hiddenDisplayIds?: unknown; peekMode?: unknown };
    return {
      hiddenDisplayIds: Array.isArray(parsed.hiddenDisplayIds)
        ? parsed.hiddenDisplayIds.filter((id): id is string => typeof id === "string")
        : [],
      peekMode: parsed.peekMode === true,
    };
  } catch {
    return null;
  }
}

function writeSession(hiddenDisplayIds: string[], peekMode: boolean) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ hiddenDisplayIds, peekMode }));
  } catch {
    // Ignore storage errors in private browsing.
  }
  if (runningInWindowsApp()) {
    void broadcastStateSync();
  }
}

let pendingWriteData: Persisted | null = null;
let pendingWriteTimer: ReturnType<typeof setTimeout> | null = null;
let lastSavePromise: Promise<unknown> | null = null;
let autoApplyInFlight = false;
let fileHydrateSeq = 0;

function stripForArchive(state: Persisted): Persisted {
  return {
    ...persistedOf(state),
    customWallpaper: "",
    snapshots: [],
    profiles: [],
    activeProfileId: null,
  };
}

function serializeForDisk(data: Persisted): Persisted {
  if (runningInWindowsApp()) {
    return { ...data, nodes: [] };
  }
  return data;
}

function reportStorageFull() {
  try {
    useCanopy.setState({
      status: "Browser storage is full — delete old snapshots/profiles or use a smaller custom wallpaper.",
    });
  } catch {
    // Store may not be initialized yet.
  }
}

function flushWriteNow(data: Persisted) {
  const payload = JSON.stringify(serializeForDisk(data));
  if (runningInWindowsApp()) {
    const task = saveWorkspaceFile(payload).then((res) => {
      if (res.ok) {
        void broadcastStateSync();
      } else {
        try {
          useCanopy.setState({
            status: res.error
              ? `Could not save workspace file to AppData: ${res.error}`
              : "Could not save workspace file to AppData.",
          });
        } catch {
          // ignore
        }
      }
    });
    lastSavePromise = task;
    // Mirror lightweight copy to localStorage best-effort for instant boot before async file load.
    if (payload.length < 1_500_000) {
      try {
        localStorage.setItem(KEY, payload);
      } catch {
        // Non-fatal on Windows; workspace.json is authoritative.
      }
    }
    return;
  }
  try {
    localStorage.setItem(KEY, payload);
  } catch {
    reportStorageFull();
  }
}

export function flushPendingWrite() {
  if (pendingWriteTimer !== null) {
    clearTimeout(pendingWriteTimer);
    pendingWriteTimer = null;
  }
  if (pendingWriteData) {
    const data = pendingWriteData;
    pendingWriteData = null;
    flushWriteNow(data);
  }
}

export async function flushPendingWriteAsync(timeoutMs = 600): Promise<void> {
  flushPendingWrite();
  const pending = lastSavePromise;
  if (!pending) return;
  await Promise.race([
    pending.catch(() => {}),
    new Promise<void>((resolve) => {
      setTimeout(resolve, timeoutMs);
    }),
  ]);
}

function write(data: Persisted) {
  if (pendingWriteTimer !== null) {
    clearTimeout(pendingWriteTimer);
    pendingWriteTimer = null;
  }
  pendingWriteData = null;
  flushWriteNow(data);
}

function writeDebounced(data: Persisted, delayMs = 100) {
  pendingWriteData = data;
  if (pendingWriteTimer !== null) return;
  pendingWriteTimer = setTimeout(() => {
    pendingWriteTimer = null;
    const toSave = pendingWriteData;
    pendingWriteData = null;
    if (toSave) flushWriteNow(toSave);
  }, delayMs);
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushPendingWrite);
  window.addEventListener("beforeunload", flushPendingWrite);
}

function persistedOf(state: Persisted): Persisted {
  return {
    pages: state.pages,
    pageId: state.pageId,
    displays: state.displays,
    displayId: state.displayId,
    wallpaper: state.wallpaper,
    customWallpaper: state.customWallpaper,
    appearance: state.appearance,
    privacyMode: state.privacyMode,
    desktopPanelsEnabled: state.desktopPanelsEnabled,
    hideWindowsDesktopIcons: state.hideWindowsDesktopIcons,
    hideDesktopDuplicateShortcuts: state.hideDesktopDuplicateShortcuts,
    windowsBootstrapped: state.windowsBootstrapped,
    peekHotkey: state.peekHotkey,
    snapshots: state.snapshots,
    profiles: state.profiles,
    activeProfileId: state.activeProfileId,
    nodes: state.nodes,
    organizer: state.organizer,
    snap: state.snap,
    snapGridSize: state.snapGridSize,
    lockLayout: state.lockLayout,
    performanceMode: state.performanceMode,
    doubleClickHide: state.doubleClickHide,
    singleClickOpen: state.singleClickOpen,
    doubleClickRollUp: state.doubleClickRollUp,
    hoverPeekRolledUp: state.hoverPeekRolledUp,
    recycleBinSortPos: state.recycleBinSortPos,
    startHidden: state.startHidden,
    autoStart: state.autoStart,
    preferAdminMode: state.preferAdminMode,
    minimizeToTray: state.minimizeToTray,
    keysOn: state.keysOn,
    iconSize: state.iconSize,
    searchWidget: state.searchWidget,
    searchAt: state.searchAt,
    showRecycleBin: state.showRecycleBin,
    recycleBinAt: state.recycleBinAt,
    hasSeenTutorial: state.hasSeenTutorial,
    hasDismissedAutoSortGuide: state.hasDismissedAutoSortGuide,
    frame: state.frame,
    lastBatch: state.lastBatch,
    undoStack: state.undoStack,
  };
}

function withPage(pages: Page[], pageId: string, edit: (page: Page) => Page): Page[] {
  return pages.map((page) => (page.id === pageId ? edit(page) : page));
}

export const useCanopy = create<CanopyState>((set, get) => ({
  ...fresh(),
  hiddenDisplayIds: [],
  peekMode: false,
  diskVersion: 0,
  selectedId: null,
  selectedDisk: null,
  highlightedPlaceId: null,
  dropTargetId: null,
  alignGuides: [],
  mergeTargetId: null,
  diskClipboard: null,
  lastDeletedPlace: null,
  previewMoves: [],
  previewNotes: [],
  previewSummary: "",
  skippedIds: [],
  status: "",
  confirm: null,
  pendingImport: null,
  query: "",
  hydrate: () => {
    void get().hydrateAsync();
  },
  hydrateAsync: async (options) => {
    const fileOnly = options?.fileOnly === true;
    const applyLoaded = (parsed: Persisted) => {
      let next = normalize(parsed);
      if (typeof window !== "undefined" && next.displays.length === 1) {
        const screenW = window.screen?.width ?? 0;
        const screenH = window.screen?.height ?? 0;
        const only = next.displays[0];
        if (only.width === 1440 && only.height === 900 && screenW >= 1440 && screenH >= 900) {
          next = { ...next, displays: [{ ...only, width: screenW, height: screenH }] };
        }
      }
      // Do NOT call write(next) here — hydrate() runs on canopy:state-sync and writing would trigger an infinite IPC loop!
      const session = readSession();
      const hiddenDisplayIds = session
        ? session.hiddenDisplayIds.filter((id) => next.displays.some((item) => item.id === id))
        : next.startHidden
          ? next.displays.map((item) => item.id)
          : [];
      const peekMode = session ? session.peekMode : false;
      const pages = prunePins(next.pages, next.nodes);
      set({ ...next, pages, hiddenDisplayIds, peekMode, previewMoves: [], previewNotes: [], skippedIds: [], status: "", confirm: null });
      if (runningInWindowsApp()) {
        void syncAllWatchedFolders(next.organizer.diskWatches, next.organizer.auto);
      }
    };

    let loadedFromLocal = false;
    if (!fileOnly) {
      try {
        const raw = localStorage.getItem(KEY);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (isPersisted(parsed)) {
            applyLoaded(parsed);
            loadedFromLocal = true;
          }
        }
      } catch {
        // Ignore a damaged save and keep the sample desk.
      }
    }

    if (!runningInWindowsApp()) {
      return loadedFromLocal;
    }

    const seq = ++fileHydrateSeq;
    const fileRaw = await loadWorkspaceFile();
    if (seq !== fileHydrateSeq) return false;
    if (fileRaw) {
      try {
        const parsed: unknown = JSON.parse(fileRaw);
        if (isPersisted(parsed)) {
          applyLoaded(parsed);
          return true;
        }
      } catch {
        // Corrupt file already handled by Rust .bak recovery; skip silently.
      }
    }
    if (!fileOnly) {
      // One-time migration: if workspace.json doesn't exist yet, seed it cleanly.
      const current = serializeForDisk(persistedOf(get()));
      await saveWorkspaceFile(JSON.stringify(current));
    }
    return loadedFromLocal;
  },
  setPage: (id) => {
    const next = { ...persistedOf(get()), pageId: id };
    write(next);
    set({ pageId: id, selectedId: null, alignGuides: [], mergeTargetId: null });
    maybeSyncOverlay(get);
  },
  setDisplay: (id) => {
    if (!get().displays.some((item) => item.id === id)) return;
    const next = { ...persistedOf(get()), displayId: id };
    write(next);
    set({ displayId: id, selectedId: null, alignGuides: [], mergeTargetId: null });
  },
  addDisplay: () => {
    const existing = get().displays;
    const maxRight = existing.reduce((max, d) => Math.max(max, (d.x ?? 0) + d.width), 0);
    const display: Display = {
      id: uid("display"),
      name: `Display ${existing.length + 1}`,
      width: 1920,
      height: 1080,
      x: maxRight,
      y: 0,
      primary: false,
      scale: 1,
    };
    const next = { ...persistedOf(get()), displays: [...existing, display], displayId: display.id };
    write(next);
    set({ displays: next.displays, displayId: display.id, status: `Added ${display.name}.` });
  },
  renameDisplay: (id, name) => {
    const displays = get().displays.map((item) => (item.id === id ? { ...item, name: name.trim() || item.name } : item));
    const next = { ...persistedOf(get()), displays };
    write(next);
    set({ displays });
  },
  resizeDisplay: (id, width, height) => {
    const safeWidth = Math.max(640, Math.round(width) || 640);
    const safeHeight = Math.max(480, Math.round(height) || 480);
    const displays = get().displays.map((item) => (item.id === id ? { ...item, width: safeWidth, height: safeHeight } : item));
    const next = { ...persistedOf(get()), displays };
    write(next);
    set({ displays });
    maybeSyncOverlay(get);
  },
  updateDisplayPosition: (id, x, y) => {
    const safeX = Number.isFinite(x) ? Math.round(x) : 0;
    const safeY = Number.isFinite(y) ? Math.round(y) : 0;
    const displays = get().displays.map((item) => (item.id === id ? { ...item, x: safeX, y: safeY } : item));
    const next = { ...persistedOf(get()), displays };
    write(next);
    set({ displays });
    maybeSyncOverlay(get);
  },
  setPrimaryDisplay: (id) => {
    const current = get().displays;
    if (!current.some((item) => item.id === id)) return;
    const displays = current.map((item) => ({ ...item, primary: item.id === id }));
    const next = { ...persistedOf(get()), displays };
    write(next);
    set({ displays, status: "Primary display updated." });
    maybeSyncOverlay(get);
  },
  applyDisplayPreset: (presetId) => {
    const preset = DISPLAY_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const state = get();
    const existing = state.displays;
    const displays: Display[] = preset.displays.map((spec, idx) => ({
      id: existing[idx]?.id ?? `display-${idx + 1}`,
      name: spec.name,
      width: spec.width,
      height: spec.height,
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      primary: spec.primary === true,
      scale: spec.scale ?? 1,
    }));
    const validIds = new Set(displays.map((d) => d.id));
    const primary = displays.find((d) => d.primary) ?? displays[0];
    const pages = state.pages.map((page) => ({
      ...page,
      places: page.places.map((place) => {
        if (validIds.has(place.displayId)) {
          const target = displays.find((d) => d.id === place.displayId)!;
          const clamped = clampPlaceToDisplay(place, target);
          return { ...place, x: clamped.x, y: clamped.y };
        }
        const clamped = clampPlaceToDisplay(place, primary);
        return { ...place, displayId: primary.id, x: clamped.x, y: clamped.y };
      }),
    }));
    const displayId = validIds.has(state.displayId) ? state.displayId : primary.id;
    const next = { ...persistedOf(state), displays, pages, displayId };
    write(next);
    set({ displays, pages, displayId, status: `Applied "${preset.label}" display layout.` });
    maybeSyncOverlay(get);
  },
  movePlaceToDisplay: (placeId, targetDisplayId) => {
    const state = get();
    const target = state.displays.find((d) => d.id === targetDisplayId);
    if (!target) return;
    const page = state.pages.find((p) => p.id === state.pageId);
    const source = page?.places.find((p) => p.id === placeId);
    if (!page || !source || source.displayId === targetDisplayId) return;
    const others = page.places.filter((p) => p.displayId === targetDisplayId);
    const clamped = clampPlaceToDisplay(source, target);
    const pos = separate(clamped.x, clamped.y, source.w, source.h, others, 16, target.width);
    const finalPos = clampPlaceToDisplay({ x: pos.x, y: pos.y, w: source.w, h: source.h }, target);
    const pages = withPage(state.pages, state.pageId, (current) => ({
      ...current,
      places: current.places.map((p) =>
        p.id === placeId
          ? {
              ...p,
              displayId: targetDisplayId,
              x: snap(finalPos.x, state.snap, state.snapGridSize),
              y: snap(finalPos.y, state.snap, state.snapGridSize),
            }
          : p,
      ),
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages, status: `Moved "${source.title}" to ${target.name}.` });
    maybeSyncOverlay(get);
  },
  removeDisplay: (id) => {
    const displays = get().displays;
    if (displays.length < 2) return;
    const fallback = displays.find((item) => item.id !== id && item.primary) ?? displays.find((item) => item.id !== id);
    if (!fallback) return;
    const pages = get().pages.map((page) => ({
      ...page,
      places: page.places.map((place) => {
        if (place.displayId !== id) return place;
        const clamped = clampPlaceToDisplay(place, fallback);
        return { ...place, displayId: fallback.id, x: clamped.x, y: clamped.y };
      }),
    }));
    const nextDisplays = displays.filter((item) => item.id !== id).map((d, idx, arr) => ({
      ...d,
      primary: d.primary || (!arr.some((x) => x.primary) && idx === 0),
    }));
    const displayId = get().displayId === id ? fallback.id : get().displayId;
    const next = { ...persistedOf(get()), pages, displays: nextDisplays, displayId };
    write(next);
    set({ pages, displays: nextDisplays, displayId });
    maybeSyncOverlay(get);
  },
  detectWindowsMonitors: async () => {
    const monitors = await listMonitors();
    if (monitors.length === 0) {
      set({ status: "Monitor auto-detect runs inside the Windows app." });
      return false;
    }
    const state = get();
    const existing = state.displays;
    const displays: Display[] = monitors.map((m, idx) => ({
      id: existing[idx]?.id ?? `display-${idx + 1}`,
      name: cleanDisplayName(m.name, idx, monitors.length),
      width: m.width,
      height: m.height,
      x: m.x,
      y: m.y,
      primary: m.primary,
      scale: m.scale,
    }));
    if (!displays.some((d) => d.primary)) displays[0].primary = true;
    const validIds = new Set(displays.map((d) => d.id));
    const primary = displays.find((d) => d.primary) ?? displays[0];
    const hasOrphans = state.pages.some((p) => p.places.some((pl) => !validIds.has(pl.displayId)));
    let snapshots = state.snapshots;
    let pages = state.pages;
    if (hasOrphans) {
      const payload = { ...persistedOf(state), snapshots: [] };
      const autoSnap: LayoutSnapshot = {
        id: uid("snap"),
        name: "Before monitor disconnect",
        at: Date.now(),
        panelCount: state.pages.reduce((sum, p) => sum + p.places.length, 0),
        pageCount: state.pages.length,
        data: JSON.stringify(payload),
      };
      snapshots = [...snapshots, autoSnap].slice(-MAX_SNAPSHOTS);
      pages = state.pages.map((page) => ({
        ...page,
        places: page.places.map((place) => {
          if (validIds.has(place.displayId)) return place;
          const clamped = clampPlaceToDisplay(place, primary);
          return { ...place, displayId: primary.id, x: clamped.x, y: clamped.y };
        }),
      }));
    }
    const displayId = validIds.has(state.displayId) ? state.displayId : primary.id;
    const next = { ...persistedOf(state), displays, displayId, pages, snapshots };
    write(next);
    set({
      displays,
      displayId,
      pages,
      snapshots,
      status: hasOrphans
        ? `Detected ${displays.length} ${displays.length === 1 ? "monitor" : "monitors"} — moved orphaned panels to ${primary.name} (snapshot saved).`
        : `Detected ${displays.length} ${displays.length === 1 ? "monitor" : "monitors"}.`,
    });
    maybeSyncOverlay(get);
    return true;
  },
  setWallpaper: (wallpaper) => {
    const next = { ...persistedOf(get()), wallpaper };
    write(next);
    set({ wallpaper });
  },
  setCustomWallpaper: (customWallpaper) => {
    const wallpaper: Wallpaper = customWallpaper ? "photo" : get().wallpaper;
    const next = { ...persistedOf(get()), customWallpaper, wallpaper };
    write(next);
    set({ customWallpaper, wallpaper });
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
  addPlace: (kind, at, targetDisplayId) => {
    const state = get();
    const page = state.pages.find((item) => item.id === state.pageId);
    if (!page) return;
    const activeDisplayId =
      targetDisplayId && state.displays.some((d) => d.id === targetDisplayId) ? targetDisplayId : state.displayId;
    const place = newPlace(kind, page.places.length, activeDisplayId, null);
    place.tint = state.appearance.defaultTint;
    if (at) {
      place.x = snap(at.x, state.snap, state.snapGridSize);
      place.y = snap(at.y, state.snap, state.snapGridSize);
      if (typeof at.w === "number" && Number.isFinite(at.w)) place.w = Math.max(240, snap(at.w, state.snap, state.snapGridSize));
      if (typeof at.h === "number" && Number.isFinite(at.h)) place.h = Math.max(160, snap(at.h, state.snap, state.snapGridSize));
    } else {
      const targetDisplay = state.displays.find((d) => d.id === activeDisplayId) ?? state.displays[0];
      const pos = separate(24, 24, place.w, place.h, page.places.filter((item) => item.displayId === activeDisplayId), 16, targetDisplay?.width ?? 3840);
      place.x = snap(pos.x, state.snap, state.snapGridSize);
      place.y = snap(pos.y, state.snap, state.snapGridSize);
    }
    const pages = withPage(state.pages, state.pageId, (current) => ({ ...current, places: [...current.places, place] }));
    const next = { ...persistedOf(state), pages };
    write(next);
    const label = kind === "apps" ? "Added App Fence." : kind === "portal" ? "Added Folder Fence." : "Added Pinboard.";
    set({ pages, status: label });
    maybeSyncOverlay(get);
  },
  addTabbedPlace: (at, targetDisplayId) => {
    const state = get();
    const page = state.pages.find((item) => item.id === state.pageId);
    if (!page) return;
    const activeDisplayId =
      targetDisplayId && state.displays.some((d) => d.id === targetDisplayId) ? targetDisplayId : state.displayId;
    const downloads = state.nodes.find((n) => n.kind === "dir" && n.parentId === null && n.name === "Downloads");
    const documents = state.nodes.find((n) => n.kind === "dir" && n.parentId === null && n.name === "Documents");
    const tab1: PanelTab = {
      id: uid("tab"),
      title: downloads?.name ?? "Downloads",
      kind: "portal",
      location: downloads?.name ?? "",
      rootId: downloads?.id ?? null,
      cwdId: downloads?.id ?? null,
    };
    const tab2: PanelTab = {
      id: uid("tab"),
      title: documents?.name ?? "Documents",
      kind: "portal",
      location: documents?.name ?? "",
      rootId: documents?.id ?? null,
      cwdId: documents?.id ?? null,
    };
    const place = newPlace("portal", page.places.length, activeDisplayId, tab1.rootId);
    place.title = "Quick Access";
    place.tint = state.appearance.defaultTint;
    place.location = tab1.location;
    place.tabs = [tab1, tab2];
    place.activeTabId = tab1.id;
    place.w = 360;
    place.h = 300;
    if (at) {
      place.x = snap(at.x, state.snap, state.snapGridSize);
      place.y = snap(at.y, state.snap, state.snapGridSize);
      if (typeof at.w === "number" && Number.isFinite(at.w)) place.w = Math.max(240, snap(at.w, state.snap, state.snapGridSize));
      if (typeof at.h === "number" && Number.isFinite(at.h)) place.h = Math.max(160, snap(at.h, state.snap, state.snapGridSize));
    } else {
      const targetDisplay = state.displays.find((d) => d.id === activeDisplayId) ?? state.displays[0];
      const pos = separate(24, 24, place.w, place.h, page.places.filter((item) => item.displayId === activeDisplayId), 16, targetDisplay?.width ?? 3840);
      place.x = snap(pos.x, state.snap, state.snapGridSize);
      place.y = snap(pos.y, state.snap, state.snapGridSize);
    }
    const pages = withPage(state.pages, state.pageId, (current) => ({ ...current, places: [...current.places, place] }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages, status: "Added tabbed panel group." });
    maybeSyncOverlay(get);
  },
  addAppToPlace: (placeId, app) => {
    const state = get();
    const pages = withPage(state.pages, state.pageId, (page) => ({
      ...page,
      places: page.places.map((place) => {
        if (place.id !== placeId) return place;
        const current = place.apps ?? [];
        const dup = current.some(
          (item) => item.name.toLowerCase() === app.name.toLowerCase() && item.target.toLowerCase() === app.target.toLowerCase(),
        );
        if (dup) return place;
        return { ...place, apps: [...current, { ...app, id: uid("app") }] };
      }),
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages, status: `Added ${app.name}.` });
  },
  batchAddAppsToPlace: (placeId, incoming) => {
    if (incoming.length === 0) return;
    const state = get();
    let addedCount = 0;
    let addedBin = false;
    let lastAddedName = "";
    const pages = withPage(state.pages, state.pageId, (page) => ({
      ...page,
      places: page.places.map((place) => {
        if (place.id !== placeId) return place;
        const current = [...(place.apps ?? [])];
        for (const app of incoming) {
          const isBin = isRecycleBinTarget(app.target);
          const dup = current.some(
            (item) =>
              (isBin && isRecycleBinTarget(item.target)) ||
              (item.name.toLowerCase() === app.name.toLowerCase() && item.target.toLowerCase() === app.target.toLowerCase()),
          );
          if (dup) continue;
          current.push({ ...app, id: uid("app") });
          addedCount += 1;
          lastAddedName = app.name;
          if (isBin) addedBin = true;
        }
        return addedCount > 0 ? { ...place, apps: current } : place;
      }),
    }));
    if (addedCount === 0) return;
    const showRecycleBin = addedBin ? true : state.showRecycleBin;
    const next = { ...persistedOf(state), pages, showRecycleBin };
    write(next);
    set({
      pages,
      showRecycleBin,
      status: addedCount === 1 ? `Added ${lastAddedName}.` : `Added ${addedCount} apps.`,
    });
  },
  removeAppFromPlace: (placeId, appId) => {
    const state = get();
    let removedBin = false;
    const pages = withPage(state.pages, state.pageId, (page) => ({
      ...page,
      places: page.places.map((place) => {
        if (place.id !== placeId) return place;
        const target = (place.apps ?? []).find((item) => item.id === appId);
        if (target && isRecycleBinTarget(target.target)) removedBin = true;
        return { ...place, apps: (place.apps ?? []).filter((item) => item.id !== appId) };
      }),
    }));
    const stillHasBinInFence = pages.some((p) =>
      p.places.some((pl) => pl.kind === "apps" && (pl.apps ?? []).some((a) => isRecycleBinTarget(a.target))),
    );
    const showRecycleBin = removedBin && !stillHasBinInFence ? false : state.showRecycleBin;
    const next = { ...persistedOf(state), pages, showRecycleBin };
    write(next);
    set({
      pages,
      showRecycleBin,
      status: removedBin && !stillHasBinInFence ? "Recycle Bin hidden." : "Removed app from fence.",
    });
  },
  batchRemoveAppsFromPlace: (placeId, appIds) => {
    if (appIds.length === 0) return;
    const dropSet = new Set(appIds);
    const state = get();
    let removedCount = 0;
    let removedBin = false;
    const pages = withPage(state.pages, state.pageId, (page) => ({
      ...page,
      places: page.places.map((place) => {
        if (place.id !== placeId) return place;
        const current = place.apps ?? [];
        const kept = current.filter((item) => {
          if (dropSet.has(item.id)) {
            if (isRecycleBinTarget(item.target)) removedBin = true;
            return false;
          }
          return true;
        });
        removedCount += current.length - kept.length;
        return kept.length === current.length ? place : { ...place, apps: kept };
      }),
    }));
    if (removedCount === 0) return;
    const stillHasBinInFence = pages.some((p) =>
      p.places.some((pl) => pl.kind === "apps" && (pl.apps ?? []).some((a) => isRecycleBinTarget(a.target))),
    );
    const showRecycleBin = removedBin && !stillHasBinInFence ? false : state.showRecycleBin;
    const next = { ...persistedOf(state), pages, showRecycleBin };
    write(next);
    set({
      pages,
      showRecycleBin,
      status: removedCount === 1 ? "Removed app from fence." : `Removed ${removedCount} apps from fence.`,
    });
  },
  reorderAppsInPlace: (placeId, fromAppId, toAppId) => {
    if (fromAppId === toAppId) return;
    const state = get();
    const pages = withPage(state.pages, state.pageId, (page) => ({
      ...page,
      places: page.places.map((place) => {
        if (place.id !== placeId) return place;
        const list = [...(place.apps ?? [])];
        const fromIdx = list.findIndex((a) => a.id === fromAppId);
        const toIdx = list.findIndex((a) => a.id === toAppId);
        if (fromIdx < 0 || toIdx < 0) return place;
        const [moved] = list.splice(fromIdx, 1);
        list.splice(toIdx, 0, moved);
        return { ...place, sort: "custom", apps: list };
      }),
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages });
  },
  moveAppBetweenPlaces: (fromPlaceId, appId, toPlaceId) => {
    if (fromPlaceId === toPlaceId) return;
    const state = get();
    let movedApp: AppShortcut | null = null;
    const targetTitle = state.pages.flatMap((p) => p.places).find((p) => p.id === toPlaceId)?.title ?? "fence";
    const pages = withPage(state.pages, state.pageId, (page) => {
      const source = page.places.find((p) => p.id === fromPlaceId);
      const found = source?.apps?.find((a) => a.id === appId);
      if (!found) return page;
      movedApp = found;
      return {
        ...page,
        places: page.places.map((place) => {
          if (place.id === fromPlaceId) {
            return { ...place, apps: (place.apps ?? []).filter((a) => a.id !== appId) };
          }
          if (place.id === toPlaceId) {
            const list = place.apps ?? [];
            if (list.some((a) => a.id === found.id)) return place;
            return { ...place, apps: [...list, found] };
          }
          return place;
        }),
      };
    });
    if (!movedApp) return;
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages, status: `Moved ${(movedApp as AppShortcut).name} to ${targetTitle}.` });
  },
  addPanelTab: (placeId, title, location, kind = "portal") => {
    const state = get();
    const trimmedLoc = location.trim();
    const fallbackTitle = kind === "apps" ? "Apps" : kind === "shelf" ? "Pinboard" : leafName(trimmedLoc) || "Tab";
    const trimmedTitle = title.trim() || fallbackTitle;
    let nextNodes = state.nodes;
    let rootId: NodeId | null = null;
    if (kind === "portal" && trimmedLoc && !isDiskPath(trimmedLoc)) {
      const parts = trimmedLoc.split(/[\\/]+/).filter((part) => part && part !== "." && part !== "..");
      const made = ensurePath(state.nodes, parts, Math.floor(Date.now() / 1000), () => uid("dir"));
      nextNodes = made.nodes;
      rootId = made.id;
    }
    const newTab: PanelTab = {
      id: uid("tab"),
      title: trimmedTitle,
      kind,
      location: kind === "portal" ? trimmedLoc : "",
      rootId,
      cwdId: rootId,
      ...(kind === "apps" ? { apps: [] } : {}),
      ...(kind === "shelf" ? { items: [] } : {}),
    };
    const pages = withPage(state.pages, state.pageId, (page) => ({
      ...page,
      places: page.places.map((place) => {
        if (place.id !== placeId) return place;
        const baseTabs =
          place.tabs && place.tabs.length > 0
            ? syncActiveTabIntoTabs(place)
            : [snapshotPlaceAsTab(place)];
        return {
          ...place,
          kind,
          tabs: [...baseTabs, newTab],
          activeTabId: newTab.id,
          location: newTab.location,
          rootId: newTab.rootId,
          cwdId: newTab.cwdId,
          items: newTab.items ?? [],
          apps: newTab.apps ?? (kind === "apps" ? [] : undefined),
        };
      }),
    }));
    const next = { ...persistedOf(state), pages, nodes: nextNodes };
    write(next);
    set({ pages, nodes: nextNodes, status: `Added tab ${trimmedTitle}.` });
  },
  removePanelTab: (placeId, tabId) => {
    const state = get();
    const pages = withPage(state.pages, state.pageId, (page) => ({
      ...page,
      places: page.places.map((place) => {
        if (place.id !== placeId || !place.tabs || place.tabs.length <= 1) return place;
        const synced = syncActiveTabIntoTabs(place);
        const remaining = synced.filter((t) => t.id !== tabId);
        const active = place.activeTabId === tabId ? remaining[0] : remaining.find((t) => t.id === place.activeTabId) ?? remaining[0];
        const nextKind = active?.kind ?? place.kind;
        return {
          ...place,
          kind: nextKind,
          tabs: remaining.length === 1 ? undefined : remaining,
          activeTabId: remaining.length === 1 ? null : active?.id ?? null,
          location: active?.location ?? place.location,
          rootId: active?.rootId ?? null,
          cwdId: active?.cwdId ?? null,
          items: active?.items ?? (nextKind === "shelf" ? [] : []),
          apps: active?.apps ?? (nextKind === "apps" ? [] : undefined),
        };
      }),
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages });
  },
  selectPanelTab: (placeId, tabId) => {
    const state = get();
    const pages = withPage(state.pages, state.pageId, (page) => ({
      ...page,
      places: page.places.map((place) => {
        if (place.id !== placeId || !place.tabs) return place;
        const synced = syncActiveTabIntoTabs(place);
        const target = synced.find((t) => t.id === tabId);
        if (!target) return place;
        const nextKind = target.kind ?? "portal";
        return {
          ...place,
          kind: nextKind,
          tabs: synced,
          activeTabId: target.id,
          location: target.location,
          rootId: target.rootId,
          cwdId: target.cwdId,
          items: target.items ?? [],
          apps: target.apps ?? (nextKind === "apps" ? [] : undefined),
        };
      }),
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages });
  },
  mergePlacesIntoTabs: (sourceId, targetId) => {
    if (sourceId === targetId) return;
    const state = get();
    const page = state.pages.find((p) => p.id === state.pageId);
    const source = page?.places.find((p) => p.id === sourceId);
    const target = page?.places.find((p) => p.id === targetId);
    if (!page || !source || !target) return;
    const targetBase = target.tabs && target.tabs.length > 0 ? syncActiveTabIntoTabs(target) : [snapshotPlaceAsTab(target)];
    const sourceTabs = source.tabs && source.tabs.length > 0 ? syncActiveTabIntoTabs(source) : [snapshotPlaceAsTab(source)];
    const mergedTabs = [...targetBase, ...sourceTabs];
    const activeTab = sourceTabs[0]!;
    const activeKind = activeTab.kind ?? source.kind;
    const pages = withPage(state.pages, state.pageId, (current) => ({
      ...current,
      places: current.places
        .filter((p) => p.id !== sourceId)
        .map((p) =>
          p.id === targetId
            ? {
                ...p,
                kind: activeKind,
                tabs: mergedTabs,
                activeTabId: activeTab.id,
                location: activeTab.location,
                rootId: activeTab.rootId,
                cwdId: activeTab.cwdId,
                items: activeTab.items ?? [],
                apps: activeTab.apps ?? (activeKind === "apps" ? [] : undefined),
                collapsed: false,
                w: Math.max(p.w, source.w),
                h: Math.max(p.h, source.h),
              }
            : p,
        ),
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages, mergeTargetId: null, alignGuides: [], status: `Merged "${source.title}" into "${target.title}" as a tab.` });
    maybeSyncOverlay(get);
  },
  detachPanelTab: (placeId, tabId, at) => {
    const state = get();
    const page = state.pages.find((p) => p.id === state.pageId);
    const parent = page?.places.find((p) => p.id === placeId);
    if (!page || !parent || !parent.tabs || parent.tabs.length <= 1) return;
    const synced = syncActiveTabIntoTabs(parent);
    const tab = synced.find((t) => t.id === tabId);
    if (!tab) return;
    const remaining = synced.filter((t) => t.id !== tabId);
    const nextActive = parent.activeTabId === tabId ? remaining[0]! : remaining.find((t) => t.id === parent.activeTabId) ?? remaining[0]!;
    const tabKind = tab.kind ?? "portal";
    const detached: Place = {
      ...newPlace(tabKind, page.places.length, parent.displayId, tab.rootId),
      title: tab.title,
      tint: parent.tint,
      location: tab.location,
      rootId: tab.rootId,
      cwdId: tab.cwdId,
      items: tab.items ?? [],
      apps: tab.apps ?? (tabKind === "apps" ? [] : undefined),
      w: parent.w,
      h: parent.h,
      x: snap(at ? at.x : parent.x + 32, state.snap, state.snapGridSize),
      y: snap(at ? at.y : parent.y + 32, state.snap, state.snapGridSize),
    };
    const nextParentKind = nextActive.kind ?? "portal";
    const pages = withPage(state.pages, state.pageId, (current) => ({
      ...current,
      places: [
        ...current.places.map((p) =>
          p.id === placeId
            ? {
                ...p,
                kind: nextParentKind,
                tabs: remaining.length === 1 ? undefined : remaining,
                activeTabId: remaining.length === 1 ? null : nextActive.id,
                location: nextActive.location,
                rootId: nextActive.rootId,
                cwdId: nextActive.cwdId,
                items: nextActive.items ?? [],
                apps: nextActive.apps ?? (nextParentKind === "apps" ? [] : undefined),
              }
            : p,
        ),
        detached,
      ],
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages, status: `Detached "${tab.title}" into its own panel.` });
    maybeSyncOverlay(get);
  },
  setAlignGuides: (alignGuides) => set({ alignGuides }),
  setMergeTarget: (mergeTargetId) => {
    if (get().mergeTargetId !== mergeTargetId) set({ mergeTargetId });
  },
  setPeekHotkey: async (peekHotkey) => {
    const normalized = normalizePeekHotkey(peekHotkey);
    const next = { ...persistedOf(get()), peekHotkey: normalized };
    write(next);
    set({ peekHotkey: normalized });
    try {
      const msg = await invokePeekHotkey(normalized);
      set({ status: msg });
    } catch (err: unknown) {
      set({ status: err instanceof Error ? err.message : "Could not register Peek hotkey." });
    }
  },
  patchAppearance: (patch) => {
    const merged: Appearance = { ...get().appearance, ...patch };
    if (patch.blurPx !== undefined && patch.blur === undefined) {
      merged.blurPx = Math.min(40, Math.max(0, Math.round(patch.blurPx)));
      merged.blur = pxToBlurPreset(merged.blurPx);
    } else if (patch.blur !== undefined && patch.blurPx === undefined) {
      merged.blurPx = blurPresetToPx(patch.blur);
    } else {
      merged.blurPx = Math.min(40, Math.max(0, Math.round(merged.blurPx)));
    }
    if (patch.radiusPx !== undefined && patch.radius === undefined) {
      merged.radiusPx = Math.min(28, Math.max(0, Math.round(patch.radiusPx)));
      merged.radius = pxToRadiusPreset(merged.radiusPx);
    } else if (patch.radius !== undefined && patch.radiusPx === undefined) {
      merged.radiusPx = radiusPresetToPx(patch.radius);
    } else {
      merged.radiusPx = Math.min(28, Math.max(0, Math.round(merged.radiusPx)));
    }
    merged.opacity = Math.min(100, Math.max(0, Math.round(merged.opacity)));
    merged.tintStrength = Math.min(80, Math.max(0, Math.round(merged.tintStrength)));
    merged.chameleonIdle = Math.min(80, Math.max(0, Math.round(merged.chameleonIdle)));
    const next = { ...persistedOf(get()), appearance: merged };
    writeDebounced(next);
    set({ appearance: merged });
  },
  applyAppearanceTheme: (patch, label) => {
    const merged: Appearance = { ...get().appearance, ...patch };
    if (patch.blurPx !== undefined && patch.blur === undefined) {
      merged.blurPx = Math.min(40, Math.max(0, Math.round(patch.blurPx)));
      merged.blur = pxToBlurPreset(merged.blurPx);
    } else if (patch.blur !== undefined && patch.blurPx === undefined) {
      merged.blurPx = blurPresetToPx(patch.blur);
    } else {
      merged.blurPx = Math.min(40, Math.max(0, Math.round(merged.blurPx)));
    }
    if (patch.radiusPx !== undefined && patch.radius === undefined) {
      merged.radiusPx = Math.min(28, Math.max(0, Math.round(patch.radiusPx)));
      merged.radius = pxToRadiusPreset(merged.radiusPx);
    } else if (patch.radius !== undefined && patch.radiusPx === undefined) {
      merged.radiusPx = radiusPresetToPx(patch.radius);
    } else {
      merged.radiusPx = Math.min(28, Math.max(0, Math.round(merged.radiusPx)));
    }
    merged.opacity = Math.min(100, Math.max(0, Math.round(merged.opacity)));
    merged.tintStrength = Math.min(80, Math.max(0, Math.round(merged.tintStrength)));
    merged.chameleonIdle = Math.min(80, Math.max(0, Math.round(merged.chameleonIdle)));

    const pages = get().pages.map((page) => ({
      ...page,
      places: page.places.map((place) => ({
        ...place,
        tint: merged.defaultTint,
        opacity: undefined,
        blurPx: undefined,
        borderStyle: undefined,
        customTint: undefined,
      })),
    }));
    const next = { ...persistedOf(get()), appearance: merged, pages };
    write(next);
    set({
      appearance: merged,
      pages,
      status: label ? `Applied "${label}" theme to all fences.` : "Appearance updated across all fences.",
    });
  },
  resetAppearance: () => {
    const merged: Appearance = { ...DEFAULT_APPEARANCE };
    const pages = get().pages.map((page) => ({
      ...page,
      places: page.places.map((place) => ({
        ...place,
        tint: merged.defaultTint,
        opacity: undefined,
        blurPx: undefined,
        borderStyle: undefined,
        customTint: undefined,
      })),
    }));
    const next = { ...persistedOf(get()), appearance: merged, pages };
    write(next);
    set({ appearance: merged, pages, status: "Appearance and fence overrides reset to defaults." });
  },
  applyTintToAllPlaces: () => {
    const { defaultTint } = get().appearance;
    const pages = get().pages.map((page) => ({
      ...page,
      places: page.places.map((place) => ({
        ...place,
        tint: defaultTint,
        customTint: undefined,
      })),
    }));
    const next = { ...persistedOf(get()), pages };
    write(next);
    set({ pages, status: "Applied default tint to all fences." });
  },
  toggleLockLayout: () => {
    const lockLayout = !get().lockLayout;
    const next = { ...persistedOf(get()), lockLayout };
    write(next);
    set({ lockLayout, status: lockLayout ? "Fence positions locked." : "Fence positions unlocked." });
  },
  setLockLayout: (lockLayout) => {
    const next = { ...persistedOf(get()), lockLayout };
    write(next);
    set({ lockLayout, status: lockLayout ? "Fence positions locked." : "Fence positions unlocked." });
  },
  togglePrivacy: () => {
    const privacyMode = !get().privacyMode;
    const next = { ...persistedOf(get()), privacyMode };
    write(next);
    set({ privacyMode, status: privacyMode ? "Privacy mode enabled — panel contents blurred." : "Privacy mode off." });
  },
  togglePeek: () => {
    const peekMode = !get().peekMode;
    set({ peekMode, status: peekMode ? "Peek active — panels brought above open windows." : "Peek off — panels returned to desktop layer." });
    writeSession(get().hiddenDisplayIds, peekMode);
    if (runningInWindowsApp() && get().desktopPanelsEnabled) {
      void get().syncWindowsOverlay();
    }
  },
  setPeek: (peekMode) => {
    set({ peekMode });
    writeSession(get().hiddenDisplayIds, peekMode);
    if (runningInWindowsApp() && get().desktopPanelsEnabled) {
      void get().syncWindowsOverlay();
    }
  },
  setDesktopPanelsEnabled: (desktopPanelsEnabled) => {
    const next = { ...persistedOf(get()), desktopPanelsEnabled };
    write(next);
    set({ desktopPanelsEnabled });
    if (!runningInWindowsApp()) {
      set({ status: desktopPanelsEnabled ? "Desktop overlay mode enabled for Windows app." : "Desktop overlay mode paused." });
      return;
    }
    if (desktopPanelsEnabled) {
      void get().syncWindowsOverlay();
    } else {
      void closeDesktopPanels();
      set({ status: "Closed Windows desktop panel windows." });
    }
  },
  setHideWindowsDesktopIcons: async (hideWindowsDesktopIcons) => {
    const next = { ...persistedOf(get()), hideWindowsDesktopIcons };
    write(next);
    set({ hideWindowsDesktopIcons });
    if (!runningInWindowsApp()) {
      set({
        status: hideWindowsDesktopIcons
          ? "Saved: Windows desktop icons will hide when running the native app."
          : "Saved: Windows desktop icons will stay visible.",
      });
      return;
    }
    const ok = await invokeHideWindowsIcons(hideWindowsDesktopIcons);
    set({
      status: ok
        ? hideWindowsDesktopIcons
          ? "Windows desktop icons hidden — Canopy fences are active."
          : "Windows desktop icons restored."
        : "Could not reach Windows desktop icon layer.",
    });
  },
  applyWidgetBounds: (placeId, bounds) => {
    const state = get();
    const cx = bounds.x + bounds.w / 2;
    const cy = bounds.y + bounds.h / 2;
    const targetDisplay =
      state.displays.find((d) => {
        const dx = d.x ?? 0;
        const dy = d.y ?? 0;
        return cx >= dx && cx <= dx + d.width && cy >= dy && cy <= dy + d.height;
      }) ??
      state.displays.find((d) => d.primary) ??
      state.displays[0];
    if (!targetDisplay) return;
    const localX = Math.max(0, Math.round(bounds.x - (targetDisplay.x ?? 0)));
    const localY = Math.max(0, Math.round(bounds.y - (targetDisplay.y ?? 0)));
    const safeW = Math.max(220, Math.round(bounds.w));
    const safeH = Math.max(44, Math.round(bounds.h));
    const pages = state.pages.map((page) => ({
      ...page,
      places: page.places.map((p) => {
        if (p.id !== placeId) return p;
        return {
          ...p,
          displayId: targetDisplay.id,
          x: localX,
          y: localY,
          w: safeW,
          h: p.collapsed ? p.h : Math.max(120, safeH),
        };
      }),
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages });
  },
  bootstrapWindowsDesktop: async (force = false) => {
    if (!runningInWindowsApp()) return false;
    const state = get();
    await get().detectWindowsMonitors();
    const hasSamplePanels = state.pages.some((p) =>
      p.places.some((pl) => pl.id === "place-downloads" || pl.id === "place-documents" || pl.id === "place-apps"),
    );
    if (!force && state.windowsBootstrapped && !hasSamplePanels) {
      void syncAllWatchedFolders(state.organizer.diskWatches, state.organizer.auto);
      if (state.desktopPanelsEnabled) {
        const mounted = await get().syncWindowsOverlay();
        if (mounted > 0 && state.hideWindowsDesktopIcons) {
          void invokeHideWindowsIcons(true);
        }
      }
      return false;
    }
    const folders = await getWindowsFolders();
    const entries = await listDesktopEntries();
    const latest = get();
    const primary = latest.displays.find((d) => d.primary) ?? latest.displays[0];
    if (!primary) return false;

    const shortcuts: AppShortcut[] = entries
      .filter((e) => e.kind === "shortcut" || (e.kind === "file" && e.name.toLowerCase().endsWith(".exe")))
      .slice(0, 80)
      .map((e) => {
        const style = guessAppStyle(e.name);
        return {
          id: uid("app"),
          name: e.name,
          target: e.path,
          glyph: style.glyph,
          color: style.color,
        };
      });

    const pad = 24;
    const gap = 16;
    const usableW = Math.max(540, primary.width - pad * 2);
    const usableH = Math.max(420, primary.height - pad * 2);
    const maxColBudget = usableW - gap;
    let leftW = Math.min(540, Math.max(260, Math.round(primary.width * 0.28)));
    let rightW = Math.min(420, Math.max(260, Math.round(primary.width * 0.22)));
    if (leftW + rightW > maxColBudget) {
      const scale = maxColBudget / (leftW + rightW);
      leftW = Math.max(240, Math.floor(leftW * scale));
      rightW = Math.max(240, maxColBudget - leftW);
    }
    const topH = Math.max(200, Math.floor((usableH - gap) * 0.54));
    const botH = Math.max(180, usableH - gap - topH);
    const botY = pad + topH + gap;
    const rightColX = Math.max(pad + leftW + gap, primary.width - rightW - pad);
    const places: Place[] = [];
    const appsFence: Place = {
      ...newPlace("apps", 0, primary.id, null),
      id: "place-win-apps",
      title: "Apps & Shortcuts",
      x: pad,
      y: pad,
      w: leftW,
      h: topH,
      sort: "custom",
      tint: "dusk",
      apps: [
        ...shortcuts,
        { id: uid("app"), name: "Recycle Bin", target: RECYCLE_BIN_TARGET, glyph: "sparkles", color: "slate" },
      ],
    };
    places.push(appsFence);

    if (folders?.desktop) {
      places.push({
        ...newPlace("portal", 1, primary.id, null),
        id: "place-win-desktop",
        title: "Desktop Files",
        location: folders.desktop,
        x: rightColX,
        y: pad,
        w: rightW,
        h: topH,
        tint: "none",
      });
    }
    if (folders?.downloads) {
      places.push({
        ...newPlace("portal", 2, primary.id, null),
        id: "place-win-downloads",
        title: "Downloads",
        location: folders.downloads,
        x: rightColX,
        y: botY,
        w: rightW,
        h: botH,
        tint: "sage",
      });
    }
    if (folders?.documents) {
      places.push({
        ...newPlace("portal", 3, primary.id, null),
        id: "place-win-documents",
        title: "Documents",
        location: folders.documents,
        x: pad,
        y: botY,
        w: leftW,
        h: botH,
        tint: "sand",
      });
    }

    const page: Page = { id: "page-home", name: "Desktop", places };
    const diskWatches = [folders?.downloads ?? ""].filter(Boolean);
    const organizer: Organizer = { ...latest.organizer, diskWatches, watchIds: [] };
    const next: Persisted = {
      ...persistedOf(latest),
      pages: [page],
      pageId: page.id,
      displayId: primary.id,
      organizer,
      desktopPanelsEnabled: true,
      showRecycleBin: true,
      windowsBootstrapped: true,
    };
    write(next);
    set({
      ...next,
      status: `Ready on your real Windows desktop (${shortcuts.length} shortcuts loaded).`,
    });
    void syncAllWatchedFolders(diskWatches, organizer.auto);
    const mounted = await get().syncWindowsOverlay();
    if (mounted > 0 && next.hideWindowsDesktopIcons) {
      void invokeHideWindowsIcons(true);
    }
    return true;
  },
  rescanDesktopShortcuts: async () => {
    if (!runningInWindowsApp()) {
      set({ status: "Desktop shortcut scan runs inside the Windows app." });
      return 0;
    }
    const entries = await listDesktopEntries();
    const shortcuts = entries.filter((e) => e.kind === "shortcut");
    const state = get();
    const page = state.pages.find((p) => p.id === state.pageId) ?? state.pages[0];
    if (!page) return 0;
    let targetFence = page.places.find((p) => p.kind === "apps");
    let added = 0;
    let nextPages = state.pages;
    if (!targetFence) {
      const primary = state.displays.find((d) => d.primary) ?? state.displays[0];
      targetFence = {
        ...newPlace("apps", page.places.length, primary?.id ?? state.displayId, null),
        title: "Apps & Shortcuts",
        x: 24,
        y: 24,
        w: 380,
        h: 360,
        apps: [],
      };
      nextPages = withPage(nextPages, page.id, (cur) => ({ ...cur, places: [targetFence!, ...cur.places] }));
    }
    const existingTargets = new Set(
      nextPages
        .flatMap((p) => p.places)
        .filter((pl) => pl.kind === "apps")
        .flatMap((pl) => (pl.apps ?? []).map((a) => a.target.toLowerCase())),
    );
    const toAdd: AppShortcut[] = [];
    for (const s of shortcuts) {
      if (existingTargets.has(s.path.toLowerCase())) continue;
      existingTargets.add(s.path.toLowerCase());
      const style = guessAppStyle(s.name);
      toAdd.push({ id: uid("app"), name: s.name, target: s.path, glyph: style.glyph, color: style.color });
      added += 1;
    }
    if (toAdd.length > 0) {
      const targetId = targetFence.id;
      nextPages = withPage(nextPages, page.id, (cur) => ({
        ...cur,
        places: cur.places.map((pl) =>
          pl.id === targetId ? { ...pl, apps: [...(pl.apps ?? []), ...toAdd] } : pl,
        ),
      }));
      const next = { ...persistedOf(state), pages: nextPages };
      write(next);
      set({ pages: nextPages, status: `Added ${added} new desktop ${added === 1 ? "shortcut" : "shortcuts"}.` });
      void get().syncWindowsOverlay();
    } else {
      set({ status: "All desktop shortcuts are already in your fences." });
    }
    return added;
  },
  syncLiveDesktopShortcuts: async () => {
    if (!runningInWindowsApp()) return;
    const [folders, entries] = await Promise.all([getWindowsFolders(), listDesktopEntries()]);
    const desktopRoots = [folders?.desktop ?? "", "C:\\Users\\Public\\Desktop"].filter(Boolean);
    const state = get();
    const page = state.pages.find((p) => p.id === state.pageId) ?? state.pages[0];
    if (!page) return;
    // Prune deleted links only — never silently re-import shortcuts the user removed from App Fences.
    const result = reconcileDesktopShortcuts(page.places, entries, desktopRoots, { pruneOnly: true });
    if (!result.changed) return;
    const pages = withPage(state.pages, page.id, (cur) => ({ ...cur, places: result.places }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({
      pages,
      status: `Removed ${result.removed} missing desktop ${result.removed === 1 ? "shortcut" : "shortcuts"}.`,
    });
  },
  syncWindowsOverlay: async () => {
    const state = get();
    if (!runningInWindowsApp() || !state.desktopPanelsEnabled) return 0;
    const boards = state.displays.map((d) => ({
      id: d.id,
      x: d.x ?? 0,
      y: d.y ?? 0,
      w: d.width,
      h: d.height,
    }));
    const count = await syncDesktopBoards(boards, state.peekMode);
    void broadcastStateSync();
    return count;
  },
  saveSnapshot: (name) => {
    const state = get();
    const label = name?.trim() || `Snapshot ${new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
    const payload = stripForArchive(state);
    const snapshot: LayoutSnapshot = {
      id: uid("snap"),
      name: label,
      at: Date.now(),
      panelCount: state.pages.reduce((sum, p) => sum + p.places.length, 0),
      pageCount: state.pages.length,
      data: JSON.stringify(payload),
    };
    const snapshots = [...state.snapshots, snapshot].slice(-MAX_SNAPSHOTS);
    const next = { ...persistedOf(state), snapshots };
    write(next);
    set({ snapshots, status: `Saved snapshot "${label}".` });
  },
  restoreSnapshot: (snapshotId) => {
    const snapItem = get().snapshots.find((s) => s.id === snapshotId);
    if (!snapItem) return;
    get().stageImport(snapItem.data);
  },
  deleteSnapshot: (snapshotId) => {
    const snapshots = get().snapshots.filter((s) => s.id !== snapshotId);
    const next = { ...persistedOf(get()), snapshots };
    write(next);
    set({ snapshots, status: "Snapshot deleted." });
  },
  saveProfile: (name) => {
    const state = get();
    const label = name?.trim() || `Profile ${state.profiles.length + 1}`;
    const payload = stripForArchive(state);
    const profile: WorkspaceProfile = {
      id: uid("prof"),
      name: label,
      updatedAt: Date.now(),
      panelCount: state.pages.reduce((sum, p) => sum + p.places.length, 0),
      pageCount: state.pages.length,
      displaySummary: displaySummaryOf(state.displays),
      data: JSON.stringify(payload),
    };
    const profiles = [...state.profiles, profile].slice(-MAX_PROFILES);
    const next = { ...persistedOf(state), profiles, activeProfileId: profile.id };
    write(next);
    set({ profiles, activeProfileId: profile.id, status: `Saved profile "${label}".` });
  },
  updateActiveProfile: () => {
    const state = get();
    if (!state.activeProfileId) return;
    const existing = state.profiles.find((p) => p.id === state.activeProfileId);
    if (!existing) return;
    const payload = stripForArchive(state);
    const updated: WorkspaceProfile = {
      ...existing,
      updatedAt: Date.now(),
      panelCount: state.pages.reduce((sum, p) => sum + p.places.length, 0),
      pageCount: state.pages.length,
      displaySummary: displaySummaryOf(state.displays),
      data: JSON.stringify(payload),
    };
    const profiles = state.profiles.map((p) => (p.id === existing.id ? updated : p));
    const next = { ...persistedOf(state), profiles };
    write(next);
    set({ profiles, status: `Saved current layout & settings to "${existing.name}".` });
  },
  switchProfile: (profileId) => {
    clearDeletedPlaceTimer();
    const state = get();
    const target = state.profiles.find((p) => p.id === profileId);
    if (!target) return;
    let profiles = state.profiles;
    if (state.activeProfileId && state.activeProfileId !== profileId) {
      const active = profiles.find((p) => p.id === state.activeProfileId);
      if (active) {
        const autoPayload = stripForArchive(state);
        const savedActive: WorkspaceProfile = {
          ...active,
          updatedAt: Date.now(),
          panelCount: state.pages.reduce((sum, p) => sum + p.places.length, 0),
          pageCount: state.pages.length,
          displaySummary: displaySummaryOf(state.displays),
          data: JSON.stringify(autoPayload),
        };
        profiles = profiles.map((p) => (p.id === active.id ? savedActive : p));
      }
    }
    try {
      const parsed: unknown = JSON.parse(target.data);
      if (!isPersisted(parsed)) {
        set({ status: `Could not load profile "${target.name}".` });
        return;
      }
      const loaded = normalize(parsed);
      const liveSummary = displaySummaryOf(state.displays);
      const loadedSummary = displaySummaryOf(loaded.displays);
      const preserveLiveDisplays = runningInWindowsApp() && liveSummary !== loadedSummary;
      const finalDisplays = preserveLiveDisplays ? state.displays : loaded.displays;
      const validIds = new Set(finalDisplays.map((d) => d.id));
      const primary = finalDisplays.find((d) => d.primary) ?? finalDisplays[0];
      const mappedPages = preserveLiveDisplays && primary
        ? loaded.pages.map((page) => ({
            ...page,
            places: page.places.map((pl) => {
              const targetDisp = validIds.has(pl.displayId) ? finalDisplays.find((d) => d.id === pl.displayId)! : primary;
              const clamped = clampPlaceToDisplay(pl, targetDisp);
              return { ...pl, displayId: targetDisp.id, x: clamped.x, y: clamped.y };
            }),
          }))
        : loaded.pages;
      const pages = prunePins(mappedPages, loaded.nodes);
      const finalDisplayId = validIds.has(loaded.displayId) ? loaded.displayId : (primary?.id ?? state.displayId);
      const next: Persisted = {
        ...loaded,
        displays: finalDisplays,
        displayId: finalDisplayId,
        pages,
        profiles,
        snapshots: state.snapshots,
        activeProfileId: target.id,
      };
      write(next);
      const hiddenDisplayIds = next.startHidden ? next.displays.map((item) => item.id) : [];
      writeSession(hiddenDisplayIds, false);
      set({
        ...next,
        hiddenDisplayIds,
        peekMode: false,
        previewMoves: [],
        previewNotes: [],
        skippedIds: [],
        confirm: null,
        pendingImport: null,
        selectedId: null,
        selectedDisk: null,
        query: "",
        status: `Switched to profile "${target.name}".`,
      });
      maybeSyncOverlay(get);
    } catch {
      set({ status: `Could not read profile "${target.name}".` });
    }
  },
  renameProfile: (profileId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const profiles = get().profiles.map((p) => (p.id === profileId ? { ...p, name: trimmed, updatedAt: Date.now() } : p));
    const next = { ...persistedOf(get()), profiles };
    write(next);
    set({ profiles, status: `Renamed profile to "${trimmed}".` });
  },
  deleteProfile: (profileId) => {
    const state = get();
    const target = state.profiles.find((p) => p.id === profileId);
    const profiles = state.profiles.filter((p) => p.id !== profileId);
    const activeProfileId = state.activeProfileId === profileId ? null : state.activeProfileId;
    const next = { ...persistedOf(state), profiles, activeProfileId };
    write(next);
    set({ profiles, activeProfileId, status: target ? `Deleted profile "${target.name}".` : "Profile deleted." });
  },
  moveRecycleBinToFence: (placeId) => {
    const state = get();
    const page = state.pages.find((p) => p.id === state.pageId) ?? state.pages[0];
    const fence = page?.places.find((p) => p.id === placeId && p.kind === "apps");
    if (!fence) return;
    const pages = state.pages.map((p) => ({
      ...p,
      places: p.places.map((pl) => {
        if (pl.kind !== "apps") return pl;
        const cleaned = (pl.apps ?? []).filter((a) => !isRecycleBinTarget(a.target));
        if (pl.id === placeId) {
          return {
            ...pl,
            apps: [...cleaned, { id: uid("app"), name: "Recycle Bin", target: RECYCLE_BIN_TARGET, glyph: "sparkles" as const, color: "slate" as const }],
          };
        }
        return cleaned.length === (pl.apps ?? []).length ? pl : { ...pl, apps: cleaned };
      }),
    }));
    const next = { ...persistedOf(state), pages, showRecycleBin: true };
    write(next);
    set({ pages, showRecycleBin: true, status: `Moved Recycle Bin into ${fence.title}.` });
  },
  restoreRecycleBinToDesktop: (fromPlaceId) => {
    const state = get();
    const pages = state.pages.map((p) => ({
      ...p,
      places: p.places.map((pl) => {
        if (pl.kind !== "apps") return pl;
        if (fromPlaceId && pl.id !== fromPlaceId) return pl;
        const filtered = (pl.apps ?? []).filter((a) => !isRecycleBinTarget(a.target));
        return filtered.length === (pl.apps ?? []).length ? pl : { ...pl, apps: filtered };
      }),
    }));
    const next = { ...persistedOf(state), pages, showRecycleBin: true };
    write(next);
    set({ pages, showRecycleBin: true, status: "Recycle Bin restored to Desktop." });
  },
  updatePlace: (id, patch, persist = true) => {
    const pages = withPage(get().pages, get().pageId, (page) => ({
      ...page,
      places: page.places.map((place) => (place.id === id ? { ...place, ...patch } : place)),
    }));
    if (persist) write({ ...persistedOf(get()), pages });
    set({ pages });
    if (persist) maybeSyncOverlay(get);
  },
  setPlaceSort: (id, sort, dir) => {
    const state = get();
    const page = state.pages.find((item) => item.id === state.pageId);
    const place = page?.places.find((item) => item.id === id);
    if (!place) return;
    const picked = dir ? { sort, sortDir: dir } : nextSortChoice(place.sort, place.sortDir, sort);
    get().updatePlace(id, picked);
    const arrow = picked.sort === "custom" ? "" : ` (${sortArrow(picked.sortDir)})`;
    set({ status: `Sorted "${place.title}" by ${sortLabel(picked.sort)}${arrow}.` });
  },
  sortDisplayPlaces: (targetDisplayId, sort, dir) => {
    const state = get();
    const activePage = state.pages.find((p) => p.id === state.pageId) ?? state.pages[0];
    if (!activePage) return;
    const targets = activePage.places.filter((p) => p.displayId === targetDisplayId);
    if (targets.length === 0) return;

    let nextDir: SortDir = dir ?? "asc";
    if (!dir) {
      if (sort === "custom") {
        nextDir = "asc";
      } else {
        const allSameSort = targets.every((p) => p.sort === sort);
        if (allSameSort) {
          const allAsc = targets.every((p) => effectiveSortDir(p.sort, p.sortDir) === "asc");
          nextDir = allAsc ? "desc" : "asc";
        } else {
          nextDir = sort === "size" || sort === "modified" ? "desc" : "asc";
        }
      }
    }

    const pages = withPage(state.pages, activePage.id, (page) => ({
      ...page,
      places: page.places.map((p) =>
        p.displayId === targetDisplayId ? { ...p, sort, sortDir: nextDir } : p,
      ),
    }));
    write({ ...persistedOf(state), pages });
    const arrow = sort === "custom" ? "" : ` (${sortArrow(nextDir)})`;
    set({ pages, status: `Sorted desktop fences by ${sortLabel(sort)}${arrow}.` });
    maybeSyncOverlay(get);
  },
  reorderDiskEntriesInPlace: (placeId, locationKey, orderedNames) => {
    const state = get();
    const page = state.pages.find((item) => item.id === state.pageId);
    const place = page?.places.find((item) => item.id === placeId);
    if (!place) return;
    get().updatePlace(placeId, {
      sort: "custom",
      order: { ...place.order, [locationKey]: orderedNames },
    });
  },
  movePlace: (id, x, y, persist = true) => {
    const state = get();
    const page = state.pages.find((item) => item.id === state.pageId);
    const place = page?.places.find((item) => item.id === id);
    if (!page || !place) return;
    const display = state.displays.find((d) => d.id === place.displayId) ?? state.displays[0];
    const maxX = display ? Math.max(0, display.width - Math.min(place.w, 160)) : 16384;
    const maxY = display ? Math.max(0, display.height - 48) : 8640;
    const clampX = (val: number) => Math.max(0, Math.min(maxX, val));
    const clampY = (val: number) => Math.max(0, Math.min(maxY, val));
    if (state.snap) {
      const others = page.places
        .filter((other) => other.id !== id && other.displayId === place.displayId)
        .map((other) => ({ x: other.x, y: other.y, w: other.w, h: other.collapsed ? 44 : other.h }));
      const aligned = alignWithNeighbors(
        { x: clampX(x), y: clampY(y), w: place.w, h: place.collapsed ? 44 : place.h },
        others,
      );
      const finalX = clampX(aligned.snappedX ? aligned.x : snap(x, true, state.snapGridSize));
      const finalY = clampY(aligned.snappedY ? aligned.y : snap(y, true, state.snapGridSize));
      if (persist) set({ alignGuides: [] });
      else set({ alignGuides: aligned.guides });
      get().updatePlace(id, { x: finalX, y: finalY }, persist);
      return;
    }
    if (persist && state.alignGuides.length > 0) set({ alignGuides: [] });
    get().updatePlace(id, { x: clampX(snap(x, false)), y: clampY(snap(y, false)) }, persist);
  },
  resizePlace: (id, w, h, persist = true) => {
    const state = get();
    const page = state.pages.find((item) => item.id === state.pageId);
    const place = page?.places.find((item) => item.id === id);
    const display = place ? state.displays.find((d) => d.id === place.displayId) ?? state.displays[0] : undefined;
    const maxW = display && place ? Math.max(240, display.width - place.x) : 16384;
    const maxH = display && place ? Math.max(160, display.height - place.y) : 8640;
    const enabled = state.snap;
    get().updatePlace(
      id,
      {
        w: Math.min(maxW, Math.max(240, snap(w, enabled, state.snapGridSize))),
        h: Math.min(maxH, Math.max(160, snap(h, enabled, state.snapGridSize))),
      },
      persist,
    );
  },
  removePlace: (id) => {
    clearDeletedPlaceTimer();
    const state = get();
    const page = state.pages.find((item) => item.id === state.pageId);
    const index = page ? page.places.findIndex((place) => place.id === id) : -1;
    const removed = index >= 0 && page ? page.places[index] : null;
    const pages = withPage(state.pages, state.pageId, (cur) => ({
      ...cur,
      places: cur.places.filter((place) => place.id !== id),
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    const deletedMsg = removed ? `Deleted "${removed.title}".` : "Deleted fence.";
    set({
      pages,
      lastDeletedPlace: removed && page ? { pageId: page.id, place: removed, index } : state.lastDeletedPlace,
      status: deletedMsg,
    });
    deletedPlaceTimer = setTimeout(() => {
      deletedPlaceTimer = null;
      const cur = get();
      set({
        lastDeletedPlace: null,
        status: cur.status === deletedMsg ? "" : cur.status,
      });
    }, 5000);
    (deletedPlaceTimer as { unref?: () => void }).unref?.();
    maybeSyncOverlay(get);
  },
  undoRemovePlace: () => {
    clearDeletedPlaceTimer();
    const state = get();
    const deleted = state.lastDeletedPlace;
    if (!deleted) return;
    const pages = withPage(state.pages, deleted.pageId, (cur) => {
      if (cur.places.some((p) => p.id === deleted.place.id)) return cur;
      const list = [...cur.places];
      const at = Math.max(0, Math.min(deleted.index, list.length));
      list.splice(at, 0, deleted.place);
      return { ...cur, places: list };
    });
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages, lastDeletedPlace: null, status: `Restored "${deleted.place.title}".` });
    maybeSyncOverlay(get);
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
      apps: source.apps ? source.apps.map((app) => ({ ...app, id: uid("app") })) : undefined,
    };
    const pages = withPage(get().pages, get().pageId, (current) => ({ ...current, places: [...current.places, copy] }));
    const next = { ...persistedOf(get()), pages };
    write(next);
    set({ pages });
    maybeSyncOverlay(get);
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
    let shelf =
      page.places.find((place) => place.kind === "shelf" && place.displayId === state.displayId) ??
      page.places.find((place) => place.kind === "shelf");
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
  pinDiskItem: (entry) => {
    const state = get();
    let pages = state.pages;
    let page = pages.find((item) => item.id === state.pageId);
    if (!page) return;
    let shelf =
      page.places.find((place) => place.kind === "shelf" && place.displayId === state.displayId) ??
      page.places.find((place) => place.kind === "shelf");
    if (!shelf) {
      shelf = newPlace("shelf", page.places.length, state.displayId);
      shelf.title = "Pinned";
      pages = withPage(pages, state.pageId, (current) => ({ ...current, places: [...current.places, shelf!] }));
      page = pages.find((item) => item.id === state.pageId)!;
    }
    const shelfId = shelf.id;
    const key = entry.path.replace(/\\/g, "/").toLowerCase();
    if (
      page.places.some((place) =>
        place.items.some((item) => item.type === "diskPin" && item.path.replace(/\\/g, "/").toLowerCase() === key),
      )
    ) {
      set({ status: `${entry.name} is already pinned.` });
      return;
    }
    const item: ShelfItem = { id: uid("dpin"), type: "diskPin", path: entry.path, name: entry.name, kind: entry.kind };
    pages = withPage(pages, state.pageId, (current) => ({
      ...current,
      places: current.places.map((place) => (place.id === shelfId ? { ...place, items: [item, ...place.items] } : place)),
    }));
    const next = { ...persistedOf(state), pages };
    write(next);
    set({ pages, status: `Pinned ${entry.name}` });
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
  highlightPlace: (highlightedPlaceId) => set({ highlightedPlaceId }),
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
      set({ pages, status: place.kind === "portal" ? "This panel is not pointed at a folder." : "Location cleared." });
      return;
    }
    if (place.kind === "shelf" || isDiskPath(trimmed)) {
      const previousLeaf = leafName(place.location);
      const nextLeaf = leafName(trimmed);
      const title =
        place.kind === "portal" &&
        (place.title === "Folder" || place.title === "Portal" || (previousLeaf !== "" && place.title === previousLeaf))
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
    const title =
      place.title === "Folder" || place.title === "Portal" || (previousLeaf !== "" && place.title === previousLeaf)
        ? nextLeaf || place.title
        : place.title;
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
  batchRemoveVirtualNodes: (ids) => {
    if (ids.length === 0) return;
    const state = get();
    const toDelete = new Set<NodeId>(ids);
    let added = true;
    while (added) {
      added = false;
      for (const node of state.nodes) {
        if (node.parentId && toDelete.has(node.parentId) && !toDelete.has(node.id)) {
          toDelete.add(node.id);
          added = true;
        }
      }
    }
    const nodes = state.nodes.filter((n) => !toDelete.has(n.id));
    if (nodes.length === state.nodes.length) return;
    const pages = prunePins(state.pages, nodes);
    const next = { ...persistedOf(state), nodes, pages };
    write(next);
    set({
      nodes,
      pages,
      selectedId: state.selectedId && toDelete.has(state.selectedId) ? null : state.selectedId,
      status: ids.length === 1 ? "Removed item." : `Removed ${ids.length} items.`,
    });
  },
  renameVirtualNode: (id, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const node = nodeById(get().nodes, id);
    if (!node) return;
    const siblings = get().nodes.filter((item) => item.id !== id);
    const name = uniqueName(siblings, node.parentId, trimmed);
    const nodes = get().nodes.map((item) => (item.id === id ? { ...item, name } : item));
    const next = { ...persistedOf(get()), nodes };
    write(next);
    set({ nodes, status: `Renamed to ${name}` });
  },
  createDiskSubfolder: async (parentPath, name) => {
    try {
      await createDiskFolder(parentPath, name);
      set((state) => ({ diskVersion: state.diskVersion + 1, status: `Created folder ${name.trim()}` }));
    } catch (err) {
      set({ status: err instanceof Error ? err.message : "Could not create folder." });
    }
  },
  createDiskFileEntry: async (parentPath, name) => {
    try {
      await createDiskFile(parentPath, name);
      set((state) => ({ diskVersion: state.diskVersion + 1, status: `Created file ${name.trim()}` }));
    } catch (err) {
      set({ status: err instanceof Error ? err.message : "Could not create file." });
    }
  },
  recycleDiskPaths: async (paths) => {
    try {
      const count = await recycleDiskEntries(paths);
      if (count > 0) {
        set((state) => ({
          selectedDisk: null,
          diskVersion: state.diskVersion + 1,
          status: `Moved ${count} ${count === 1 ? "item" : "items"} to Recycle Bin.`,
        }));
        return true;
      }
      return false;
    } catch (err) {
      set({ status: err instanceof Error ? err.message : "Could not move to Recycle Bin." });
      return false;
    }
  },
  setDiskClipboard: (diskClipboard) => {
    set({
      diskClipboard,
      status: diskClipboard
        ? `${diskClipboard.mode === "cut" ? "Cut" : "Copied"} ${diskClipboard.paths.length} ${diskClipboard.paths.length === 1 ? "item" : "items"}.`
        : "",
    });
  },
  pasteDiskClipboard: async (destDir) => {
    const clip = get().diskClipboard;
    if (!clip || clip.paths.length === 0) return;
    try {
      const count = await pasteDiskEntries(clip.paths, destDir, clip.mode);
      set((state) => ({
        diskClipboard: clip.mode === "cut" ? null : state.diskClipboard,
        diskVersion: state.diskVersion + 1,
        status: `${clip.mode === "cut" ? "Moved" : "Copied"} ${count} ${count === 1 ? "item" : "items"}.`,
      }));
    } catch (err) {
      set({ status: err instanceof Error ? err.message : "Could not paste items." });
    }
  },
  moveDiskEntryToFolder: async (fromPath, toDir) => {
    try {
      const count = await pasteDiskEntries([fromPath], toDir, "cut");
      if (count > 0) {
        set((state) => ({
          diskVersion: state.diskVersion + 1,
          status: `Moved ${leafName(fromPath)} to ${leafName(toDir)}.`,
        }));
      }
    } catch (err) {
      set({ status: err instanceof Error ? err.message : "Could not move item." });
    }
  },
  renameDiskItem: async (path, newName) => {
    try {
      const nextPath = await renameDiskEntry(path, newName);
      const nextName = leafName(nextPath) || newName.trim();
      const oldLower = path.replace(/\\/g, "/").toLowerCase();
      const pages = get().pages.map((page) => ({
        ...page,
        places: page.places.map((place) => ({
          ...place,
          items: place.items.map((item) =>
            item.type === "diskPin" && item.path.replace(/\\/g, "/").toLowerCase() === oldLower
              ? { ...item, path: nextPath, name: nextName }
              : item,
          ),
        })),
      }));
      const selectedDisk = get().selectedDisk;
      const updatedSelection =
        selectedDisk && selectedDisk.path.replace(/\\/g, "/").toLowerCase() === oldLower
          ? { ...selectedDisk, path: nextPath, name: nextName }
          : selectedDisk;
      const next = { ...persistedOf(get()), pages };
      write(next);
      set((state) => ({
        pages,
        selectedDisk: updatedSelection,
        diskVersion: state.diskVersion + 1,
        status: `Renamed to ${nextName}`,
      }));
    } catch (err) {
      set({ status: err instanceof Error ? err.message : "Could not rename." });
    }
  },
  moveDiskFileToFolder: async (fromPath, toDir) => {
    const name = leafName(fromPath);
    if (!name) return;
    const fromParent = parentDiskPath(fromPath);
    if (fromParent && fromParent.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === toDir.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()) {
      return;
    }
    const toPath = joinDisk(toDir, name);
    try {
      const results = await transferFiles([{ from: fromPath, to: toPath, mode: "move" }]);
      const res = results[0];
      if (!res?.ok) {
        set({ status: res?.error || "Could not move file." });
        return;
      }
      const move: PlannedMove = {
        fileId: `disk:${fromPath}`,
        fromParentId: fromParent ?? toDir,
        watchId: toDir,
        toParentParts: [],
        name,
        rule: "Drag",
        fromPath,
        toPath,
        action: "move",
        clash: false,
        diskFrom: fromPath,
        diskTo: toPath,
      };
      const undoStack = [...get().undoStack, [move]].slice(-MAX_UNDO_STACK);
      const next = { ...persistedOf(get()), undoStack, lastBatch: undoStack.at(-1) ?? [] };
      write(next);
      set((state) => ({ undoStack, lastBatch: next.lastBatch, diskVersion: state.diskVersion + 1, status: `Moved ${name}` }));
    } catch (err) {
      set({ status: err instanceof Error ? err.message : "Could not move file." });
    }
  },
  connectWindowsFolders: async () => {
    const folders = await getWindowsFolders();
    if (!folders) {
      set({ status: "Connecting real folders works inside the Windows app." });
      return;
    }
    const targets: Array<{ title: string; path: string; tint: Place["tint"] }> = (
      [
        { title: "Downloads", path: folders.downloads, tint: "none" },
        { title: "Documents", path: folders.documents, tint: "sage" },
        { title: "Desktop", path: folders.desktop, tint: "none" },
      ] satisfies Array<{ title: string; path: string; tint: Place["tint"] }>
    ).filter((item) => item.path.length > 0);
    if (targets.length === 0) {
      set({ status: "Could not locate Windows user folders." });
      return;
    }
    const state = get();
    const pages = withPage(state.pages, state.pageId, (page) => {
      const places = [...page.places];
      targets.forEach((target, idx) => {
        const match = places.findIndex((p) => p.kind === "portal" && p.title.toLowerCase() === target.title.toLowerCase());
        if (match >= 0) {
          places[match] = { ...places[match], location: target.path, rootId: null, cwdId: null };
        } else {
          const created = newPlace("portal", places.length + idx, state.displayId, null);
          created.title = target.title;
          created.location = target.path;
          created.tint = target.tint;
          const targetDisplay = state.displays.find((d) => d.id === state.displayId) ?? state.displays[0];
          const pos = separate(24, 24, created.w, created.h, places.filter((p) => p.displayId === state.displayId), 16, targetDisplay?.width ?? 3840);
          created.x = snap(pos.x, state.snap, state.snapGridSize);
          created.y = snap(pos.y, state.snap, state.snapGridSize);
          places.push(created);
        }
      });
      return { ...page, places };
    });
    const diskWatches = folders.downloads && !state.organizer.diskWatches.includes(folders.downloads)
      ? [...state.organizer.diskWatches, folders.downloads]
      : state.organizer.diskWatches;
    const organizer = { ...state.organizer, diskWatches };
    const next = { ...persistedOf(state), pages, organizer };
    write(next);
    set((s) => ({ pages, organizer, diskVersion: s.diskVersion + 1, status: "Connected Windows folders." }));
    if (runningInWindowsApp()) void syncAllWatchedFolders(organizer.diskWatches, organizer.auto);
  },
  handleOsDrop: async (paths, placeId) => {
    const page = get().pages.find((item) => item.id === get().pageId);
    const place = page?.places.find((item) => item.id === placeId);
    if (!place || paths.length === 0) return;
    if (place.kind === "shelf") {
      for (const path of paths) {
        get().pinDiskItem({ path, name: leafName(path) || path, kind: "file" });
      }
      return;
    }
    if (place.kind === "apps") {
      for (const path of paths) {
        const rawName = leafName(path) || path;
        const stem = rawName.replace(/\.(exe|lnk|url|bat|cmd|appref-ms)$/i, "");
        const style = guessAppStyle(stem, path);
        get().addAppToPlace(placeId, { name: stem, target: path, glyph: style.glyph, color: style.color });
      }
      return;
    }
    if (!isDiskPath(place.location)) {
      set({ status: "Connect this folder panel to a Windows folder to drop files into it." });
      return;
    }
    for (const path of paths) {
      await get().moveDiskEntryToFolder(path, place.location);
    }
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
    if (runningInWindowsApp()) void syncAllWatchedFolders(organizer.diskWatches, organizer.auto);
  },
  removeDiskWatch: (path) => {
    const organizer = { ...get().organizer, diskWatches: get().organizer.diskWatches.filter((item) => item !== path) };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer });
    if (runningInWindowsApp()) void syncAllWatchedFolders(organizer.diskWatches, organizer.auto);
  },
  toggleSkipped: (id) => {
    const skippedIds = get().skippedIds.includes(id) ? get().skippedIds.filter((item) => item !== id) : [...get().skippedIds, id];
    set({ skippedIds });
  },
  setAllMovesSelected: (selected) => {
    if (selected) {
      set({ skippedIds: [] });
      return;
    }
    const allIds = Array.from(new Set(get().previewMoves.filter((m) => !m.clash).map((m) => m.fileId)));
    set({ skippedIds: allIds });
  },
  setRuleMovesSelected: (ruleName, selected) => {
    const groupIds = Array.from(
      new Set(get().previewMoves.filter((m) => !m.clash && m.rule === ruleName).map((m) => m.fileId)),
    );
    if (groupIds.length === 0) return;
    const current = new Set(get().skippedIds);
    if (selected) {
      for (const id of groupIds) current.delete(id);
    } else {
      for (const id of groupIds) current.add(id);
    }
    set({ skippedIds: Array.from(current) });
  },
  setAllRulesEnabled: (enabled) => {
    const organizer = {
      ...get().organizer,
      rules: get().organizer.rules.map((rule) => ({ ...rule, enabled })),
    };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer, previewMoves: [], previewNotes: [], skippedIds: [] });
  },
  applyStructureToAllRules: (mode) => {
    const organizer = {
      ...get().organizer,
      rules: get().organizer.rules.map((rule) => ({
        ...rule,
        dest: applyFolderStructure(rule.dest, mode),
      })),
    };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    const label =
      mode === "flat" ? "Flat (no date folders)" : mode === "year" ? "By Year" : mode === "year-month" ? "By Year-Month" : "By Extension";
    set({ organizer, previewMoves: [], previewNotes: [], skippedIds: [], status: `Folder structure set to ${label}. Click Preview to update.` });
  },
  patchOrganizer: (patch) => {
    const organizer = { ...get().organizer, ...patch };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer });
    if ("auto" in patch && runningInWindowsApp()) {
      void syncAllWatchedFolders(organizer.diskWatches, organizer.auto);
    }
  },
  patchRule: (id, patch) => {
    const organizer = {
      ...get().organizer,
      rules: get().organizer.rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)),
    };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer, previewMoves: [], previewNotes: [], skippedIds: [] });
  },
  addRule: () => {
    const existingNames = new Set(get().organizer.rules.map((r) => r.name.toLowerCase()));
    let name = "Custom Rule";
    let n = 2;
    while (existingNames.has(name.toLowerCase())) {
      name = `Custom Rule ${n}`;
      n += 1;
    }
    const rule: Rule = {
      id: uid("rule"),
      name,
      enabled: true,
      exts: [],
      contains: "",
      regex: "",
      minMb: 0,
      olderDays: 0,
      dest: "{watch}/Custom",
      action: "move",
    };
    const organizer = { ...get().organizer, rules: [rule, ...get().organizer.rules] };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer, previewMoves: [], previewNotes: [], skippedIds: [], status: `Added "${name}" at the top — add an extension or keyword to match files.` });
    return rule.id;
  },
  duplicateRule: (id) => {
    const rules = get().organizer.rules;
    const index = rules.findIndex((r) => r.id === id);
    if (index < 0) return null;
    const source = rules[index]!;
    const existingNames = new Set(rules.map((r) => r.name.toLowerCase()));
    let name = `${source.name} copy`;
    let n = 2;
    while (existingNames.has(name.toLowerCase())) {
      name = `${source.name} copy ${n}`;
      n += 1;
    }
    const copy: Rule = { ...source, id: uid("rule"), name, exts: [...source.exts] };
    const nextRules = [...rules];
    nextRules.splice(index + 1, 0, copy);
    const organizer = { ...get().organizer, rules: nextRules };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer, previewMoves: [], previewNotes: [], skippedIds: [], status: `Duplicated rule as "${name}".` });
    return copy.id;
  },
  moveRuleToTop: (id) => {
    const rules = [...get().organizer.rules];
    const index = rules.findIndex((r) => r.id === id);
    if (index <= 0) return;
    const [rule] = rules.splice(index, 1);
    rules.unshift(rule);
    const organizer = { ...get().organizer, rules };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer, previewMoves: [], previewNotes: [], skippedIds: [] });
  },
  removeRule: (id) => {
    const organizer = { ...get().organizer, rules: get().organizer.rules.filter((rule) => rule.id !== id) };
    const next = { ...persistedOf(get()), organizer };
    write(next);
    set({ organizer, previewMoves: [], previewNotes: [], skippedIds: [] });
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
    set({ organizer, previewMoves: [], previewNotes: [], skippedIds: [] });
  },
  preview: async () => {
    const now = Math.floor(Date.now() / 1000);
    const organizer = get().organizer;
    const parts = [previewOrganizer(get().nodes, organizer, now)];
    const diskWaiting = organizer.diskWatches.length > 0 && !runningInWindowsApp();
    if (runningInWindowsApp()) {
      if (organizer.auto) void syncAllWatchedFolders(organizer.diskWatches, organizer.auto);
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
    const summary = previewStatus(result, diskWaiting);
    set({
      previewMoves: result.moves,
      previewNotes: result.notes,
      previewSummary: summary,
      skippedIds: [],
      status: summary,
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
    const conflicts =
      page && display
        ? deskConflicts(page.places, display, get().nodes, get().organizer).filter((conflict) => conflict.kind === "rule")
        : [];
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
    let diskTouched = false;
    if (disk.length > 0) {
      if (!runningInWindowsApp()) failures.push("Disk folders are organized when Canopy runs on Windows.");
      else {
        const results = await transferFiles(disk.map((move) => ({ from: move.diskFrom!, to: move.diskTo!, mode: move.action })));
        for (let index = 0; index < results.length; index += 1) {
          const result = results[index];
          const move = disk[index] ?? disk.find((item) => item.diskFrom === result.from);
          if (!result.ok || !move) {
            failures.push(`${result.from}: ${result.error || "Did not land"}`);
            continue;
          }
          diskTouched = true;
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
    const undoStack = done.length > 0 ? [...get().undoStack, done].slice(-MAX_UNDO_STACK) : get().undoStack;
    const lastBatch = undoStack.at(-1) ?? [];
    const next = { ...persistedOf(get()), nodes: applied.nodes, lastBatch, undoStack, organizer };
    write(next);
    set((state) => ({
      nodes: applied.nodes,
      organizer,
      lastBatch,
      undoStack,
      diskVersion: diskTouched ? state.diskVersion + 1 : state.diskVersion,
      previewMoves: [],
      previewNotes: [],
      previewSummary: summary,
      skippedIds: [],
      confirm: null,
      status: summary,
    }));
  },
  undo: async () => {
    const stack = get().undoStack;
    const batch = stack.at(-1) ?? get().lastBatch;
    if (!batch || batch.length === 0) return;
    const nodes = undoMoves(get().nodes, batch.filter((move) => !move.diskFrom));
    const disk = batch.filter((move) => move.diskFrom && move.diskTo);
    let failed = 0;
    let diskTouched = false;
    if (disk.length > 0 && runningInWindowsApp()) {
      const results = await undoTransfers(disk.map((move) => ({ from: move.diskFrom!, to: move.diskTo!, mode: move.action })));
      failed = results.filter((item) => !item.ok).length;
      diskTouched = results.some((item) => item.ok);
    }
    const undoStack = stack.length > 0 ? stack.slice(0, -1) : [];
    const lastBatch = undoStack.at(-1) ?? [];
    const next = { ...persistedOf(get()), nodes, lastBatch, undoStack };
    write(next);
    set((state) => ({
      nodes,
      lastBatch,
      undoStack,
      diskVersion: diskTouched ? state.diskVersion + 1 : state.diskVersion,
      previewSummary: failed ? `Undid ${batch.length}. ${failed} disk undo failed.` : `Undid ${batch.length}`,
      status: failed ? `Undid ${batch.length}. ${failed} disk undo failed.` : `Undid ${batch.length}`,
    }));
  },
  ask: (which) => set({ confirm: which, pendingImport: which === "import" ? get().pendingImport : null }),
  reset: () => {
    clearDeletedPlaceTimer();
    const next = fresh();
    write(next);
    const hide = next.startHidden ? next.displays.map((item) => item.id) : [];
    writeSession(hide, false);
    set({ ...next, peekMode: false, previewMoves: [], previewNotes: [], previewSummary: "", skippedIds: [], status: "Sample workspace restored", confirm: null, pendingImport: null, selectedId: null, hiddenDisplayIds: hide });
    maybeSyncOverlay(get);
  },
  rollPlaces: (collapsed, targetDisplayId) => {
    const displayId =
      targetDisplayId && get().displays.some((d) => d.id === targetDisplayId) ? targetDisplayId : get().displayId;
    const pages = withPage(get().pages, get().pageId, (page) => ({
      ...page,
      places: page.places.map((place) => (place.displayId === displayId ? { ...place, collapsed } : place)),
    }));
    const next = { ...persistedOf(get()), pages };
    write(next);
    set({ pages, status: collapsed ? "Collapsed" : "Expanded" });
    maybeSyncOverlay(get);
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
    const state = get();
    const pending = state.pendingImport;
    if (!pending) {
      set({ confirm: null });
      return;
    }
    const pages = prunePins(pending.pages, pending.nodes);
    const profiles = pending.profiles.length > 0 ? pending.profiles : state.profiles;
    const snapshots = pending.snapshots.length > 0 ? pending.snapshots : state.snapshots;
    const activeProfileId =
      pending.activeProfileId && profiles.some((p) => p.id === pending.activeProfileId)
        ? pending.activeProfileId
        : state.activeProfileId && profiles.some((p) => p.id === state.activeProfileId)
          ? state.activeProfileId
          : null;
    const next = { ...pending, pages, profiles, snapshots, activeProfileId };
    write(next);
    const hiddenDisplayIds = next.startHidden ? next.displays.map((item) => item.id) : [];
    writeSession(hiddenDisplayIds, false);
    set({
      ...next,
      hiddenDisplayIds,
      peekMode: false,
      pendingImport: null,
      previewMoves: [],
      previewNotes: [],
      previewSummary: "",
      confirm: null,
      selectedId: null,
      status: "Layout imported",
      query: "",
    });
    maybeSyncOverlay(get);
  },
  toggleHidden: (targetDisplayId) => {
    const id =
      targetDisplayId && get().displays.some((d) => d.id === targetDisplayId) ? targetDisplayId : get().displayId;
    const hidden = get().hiddenDisplayIds.includes(id);
    const hiddenDisplayIds = hidden
      ? get().hiddenDisplayIds.filter((item) => item !== id)
      : [...get().hiddenDisplayIds, id];
    set({ hiddenDisplayIds });
    writeSession(hiddenDisplayIds, get().peekMode);
    maybeSyncOverlay(get);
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
  setPreferAdminMode: (on) => {
    const next = { ...persistedOf(get()), preferAdminMode: on };
    write(next);
    set({ preferAdminMode: on });
  },
  setMinimizeToTray: (on) => {
    const next = { ...persistedOf(get()), minimizeToTray: on };
    write(next);
    set({ minimizeToTray: on, status: on ? "Closing hides Canopy to the system tray." : "Closing exits Canopy." });
    void invokeMinimizeToTray(on);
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
  setShowRecycleBin: (showRecycleBin) => {
    const next = { ...persistedOf(get()), showRecycleBin };
    write(next);
    set({ showRecycleBin, status: showRecycleBin ? "Recycle Bin shown." : "Recycle Bin hidden everywhere." });
  },
  setHideDesktopDuplicateShortcuts: (hideDesktopDuplicateShortcuts) => {
    const next = { ...persistedOf(get()), hideDesktopDuplicateShortcuts };
    write(next);
    set({ hideDesktopDuplicateShortcuts });
  },
  setRecycleBinAt: (pos, persist = true) => {
    const recycleBinAt = pos
      ? { x: Math.max(0, Math.round(pos.x)), y: Math.max(0, Math.round(pos.y)) }
      : null;
    if (persist) write({ ...persistedOf(get()), recycleBinAt });
    set({ recycleBinAt });
  },
  setHasSeenTutorial: (hasSeenTutorial) => {
    const next = { ...persistedOf(get()), hasSeenTutorial };
    write(next);
    set({ hasSeenTutorial });
  },
  setAutoSortGuideDismissed: (hasDismissedAutoSortGuide) => {
    const next = { ...persistedOf(get()), hasDismissedAutoSortGuide };
    write(next);
    set({ hasDismissedAutoSortGuide });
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
  bumpDisk: () => set((state) => ({ diskVersion: state.diskVersion + 1 })),
  toggleSnap: () => {
    const snapOn = !get().snap;
    const next = { ...persistedOf(get()), snap: snapOn };
    write(next);
    set({ snap: snapOn });
  },
  setSnapGridSize: (snapGridSize) => {
    const next = { ...persistedOf(get()), snapGridSize };
    write(next);
    set({ snapGridSize, status: `Snap grid set to ${snapGridSize}px.` });
  },
  setPerformanceMode: (performanceMode) => {
    const next = { ...persistedOf(get()), performanceMode };
    write(next);
    set({ performanceMode, status: performanceMode ? "Performance mode enabled (reduced animations & lightweight glass)." : "Performance mode disabled." });
  },
  setDoubleClickHide: (doubleClickHide) => {
    const next = { ...persistedOf(get()), doubleClickHide };
    write(next);
    set({ doubleClickHide });
  },
  setSingleClickOpen: (singleClickOpen) => {
    const next = { ...persistedOf(get()), singleClickOpen };
    write(next);
    set({ singleClickOpen, status: singleClickOpen ? "Single-click to open enabled." : "Double-click to open enabled." });
  },
  setDoubleClickRollUp: (doubleClickRollUp) => {
    const next = { ...persistedOf(get()), doubleClickRollUp };
    write(next);
    set({ doubleClickRollUp });
  },
  setHoverPeekRolledUp: (hoverPeekRolledUp) => {
    const next = { ...persistedOf(get()), hoverPeekRolledUp };
    write(next);
    set({ hoverPeekRolledUp });
  },
  setRecycleBinSortPos: (recycleBinSortPos) => {
    const next = { ...persistedOf(get()), recycleBinSortPos };
    write(next);
    set({ recycleBinSortPos });
  },
  select: (id) => set({ selectedId: id, selectedDisk: id ? null : get().selectedDisk }),
  selectDisk: (selectedDisk) => set({ selectedDisk, selectedId: selectedDisk ? null : get().selectedId }),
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
  runAutoApply: async () => {
    if (autoApplyInFlight) return 0;
    const state = get();
    if (!state.organizer.auto || !state.organizer.autoApply) return 0;
    autoApplyInFlight = true;
    try {
      await get().preview();
      const afterPreview = get();
      const eligible = chosenMoves(afterPreview.previewMoves, []);
      if (eligible.length === 0) return 0;
      await get().apply();
      const movedCount = eligible.length;
      set({
        status: `Auto-Sort organized ${movedCount} ${movedCount === 1 ? "file" : "files"} (Undo available in Auto-Sort).`,
      });
      return movedCount;
    } finally {
      autoApplyInFlight = false;
    }
  },
}));
