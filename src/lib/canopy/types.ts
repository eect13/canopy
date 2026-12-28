export type NodeId = string;

export type FsNode = {
  id: NodeId;
  parentId: NodeId | null;
  name: string;
  kind: "file" | "dir";
  size: number;
  mtime: number;
  text?: string;
  path?: string;
};

export type SortKey = "name" | "type" | "size" | "modified" | "custom";
export type SortDir = "asc" | "desc";
export type RecycleBinSortPos = "first" | "last" | "normal";
export type SnapGridSize = 8 | 16 | 24;

export type EntryStat = {
  size: number;
  mtime: number;
  kind: "file" | "dir";
};

export type ShelfItem =
  | { id: string; type: "note"; body: string }
  | { id: string; type: "pin"; nodeId: NodeId }
  | { id: string; type: "diskPin"; path: string; name: string; kind: "file" | "dir" };

export type DiskSelection = {
  path: string;
  name: string;
  kind: "file" | "dir";
  size: number;
  mtime: number;
};

export type MonitorInfo = {
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  primary: boolean;
  scale: number;
};

export type WindowsFolders = {
  desktop: string;
  downloads: string;
  documents: string;
};

export type Tint = "none" | "sage" | "sand" | "clay" | "bloom" | "dusk" | "tide" | "ink";

export type IconSize = "small" | "medium" | "large";

export type Frame = {
  x: number;
  y: number;
  w: number;
  h: number;
  maximized: boolean;
};

export type PanelTab = {
  id: string;
  title: string;
  kind?: Place["kind"];
  location: string;
  rootId: NodeId | null;
  cwdId: NodeId | null;
  items?: ShelfItem[];
  apps?: AppShortcut[];
};

export type IconTheme = "windows" | "canopy";
export type BorderStyle = "none" | "hairline" | "crisp" | "accent";
export type ShadowDepth = "none" | "soft" | "deep";
export type GridDensity = "compact" | "balanced" | "airy";
export type AccentColorId = "lime" | "sky" | "amber" | "rose" | "violet" | "emerald" | "mono";
export type TitleAlign = "left" | "center" | "right";
export type TitleSize = "compact" | "normal" | "large";
export type LabelSize = "sm" | "md" | "lg";

export type Appearance = {
  opacity: number;
  blur: "none" | "subtle" | "frosted" | "heavy";
  blurPx: number;
  radius: "sharp" | "rounded" | "soft" | "pill";
  radiusPx: number;
  headerStyle: "subtle" | "filled" | "autohide" | "minimal";
  defaultTint: Tint;
  customTintColor: string;
  tintStrength: number;
  borderStyle: BorderStyle;
  shadow: ShadowDepth;
  titleAlign: TitleAlign;
  titleSize: TitleSize;
  gridDensity: GridDensity;
  labelSize: LabelSize;
  labelLines: 1 | 2;
  labelShadow: boolean;
  accentColor: AccentColorId;
  iconTheme: IconTheme;
  chameleon: boolean;
  chameleonIdle: number;
  liveWallpaperBlur: boolean;
};

export type WindowsWallpaperInfo = {
  dataUrl: string | null;
  backgroundColor: string;
  fit: "fill" | "fit" | "stretch" | "tile" | "center" | "span";
  screenWidth: number;
  screenHeight: number;
  workOffsetX: number;
  workOffsetY: number;
};

export type AlignGuide = {
  axis: "x" | "y";
  pos: number;
  start: number;
  end: number;
};

export type DisplayPresetId = "single" | "laptop-external" | "dual-side" | "ultrawide" | "uhd-4k" | "dual-4k" | "uhd-8k" | "triple";

export type PeekHotkey = "Alt+Shift+Space" | "Ctrl+Alt+Space" | "Alt+Space" | "Off";

export type LayoutSnapshot = {
  id: string;
  name: string;
  at: number;
  panelCount: number;
  pageCount: number;
  data: string;
};

export type WorkspaceProfile = {
  id: string;
  name: string;
  updatedAt: number;
  panelCount: number;
  pageCount: number;
  displaySummary?: string;
  data: string;
};

export type AppGlyph =
  | "globe"
  | "code"
  | "terminal"
  | "folder"
  | "mail"
  | "message"
  | "music"
  | "gamepad"
  | "image"
  | "video"
  | "file"
  | "calculator"
  | "settings"
  | "calendar"
  | "sparkles"
  | "compass";

export type AppColor = "lime" | "sky" | "violet" | "amber" | "coral" | "emerald" | "rose" | "slate";

export type AppShortcut = {
  id: string;
  name: string;
  target: string;
  glyph: AppGlyph;
  color: AppColor;
};

export type InstalledApp = {
  name: string;
  target: string;
  category: string;
};

export type DesktopEntry = {
  name: string;
  path: string;
  kind: "shortcut" | "file" | "dir";
  isPublic: boolean;
};

export type Place = {
  id: string;
  title: string;
  kind: "shelf" | "portal" | "apps";
  displayId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  collapsed: boolean;
  view: "list" | "icons";
  sort: SortKey;
  sortDir?: SortDir;
  order: Record<string, string[]>;
  rootId: NodeId | null;
  cwdId: NodeId | null;
  items: ShelfItem[];
  tint: Tint;
  location: string;
  tabs?: PanelTab[];
  activeTabId?: string | null;
  apps?: AppShortcut[];
  excludeFromQuickHide?: boolean;
  opacity?: number;
  blurPx?: number;
  borderStyle?: BorderStyle;
  customTint?: string;
};

export type Display = {
  id: string;
  name: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
  primary?: boolean;
  scale?: number;
};

export type Wallpaper = "photo" | "plain";

export type Page = {
  id: string;
  name: string;
  places: Place[];
};

export type RuleAction = "move" | "copy";

export type Rule = {
  id: string;
  name: string;
  enabled: boolean;
  exts: string[];
  contains: string;
  regex: string;
  minMb: number;
  olderDays: number;
  dest: string;
  action?: RuleAction;
};

export type RunRecord = {
  id: string;
  at: number;
  summary: string;
  lines: string[];
};

export type Organizer = {
  watchIds: NodeId[];
  diskWatches: string[];
  recursive: boolean;
  auto: boolean;
  autoApply?: boolean;
  excludes: string;
  rules: Rule[];
  archiveDir: string;
  duplicateMinMb: number;
  history: RunRecord[];
};

export type PlannedMove = {
  fileId: NodeId;
  fromParentId: NodeId;
  watchId: NodeId;
  toParentParts: string[];
  name: string;
  rule: string;
  fromPath: string;
  toPath: string;
  action: RuleAction;
  clash: boolean;
  copyId?: string;
  diskFrom?: string;
  diskTo?: string;
};

export type PreviewNote = {
  name: string;
  path: string;
  kind: "settled" | "skipped" | "unmatched" | "clash" | "fresh";
};

export type PreviewResult = {
  moves: PlannedMove[];
  notes: PreviewNote[];
  fresh: number;
  excluded: number;
  unmatched: number;
  clashes: number;
  settled: number;
};

export type DupFile = {
  id: string;
  name: string;
  path: string;
  size: number;
  hash: string;
};

export type DupGroup = {
  hash: string;
  size: number;
  files: DupFile[];
};

export type LargeFile = {
  id: string;
  name: string;
  path: string;
  size: number;
  parentId: NodeId | null;
  watchId: string;
};
