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

export type ShelfItem =
  | { id: string; type: "note"; body: string }
  | { id: string; type: "pin"; nodeId: NodeId };

export type Tint = "none" | "sage" | "sand" | "clay" | "bloom" | "dusk" | "tide" | "ink";

export type IconSize = "small" | "medium" | "large";

export type Frame = {
  x: number;
  y: number;
  w: number;
  h: number;
  maximized: boolean;
};

export type Place = {
  id: string;
  title: string;
  kind: "shelf" | "portal";
  displayId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  collapsed: boolean;
  view: "list" | "icons";
  sort: SortKey;
  order: Record<string, string[]>;
  rootId: NodeId | null;
  cwdId: NodeId | null;
  items: ShelfItem[];
  tint: Tint;
  location: string;
};

export type Display = {
  id: string;
  name: string;
  width: number;
  height: number;
};

export type Wallpaper = "grove" | "plain";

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
