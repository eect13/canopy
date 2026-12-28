import type { AlignGuide, Display, DisplayPresetId, EntryStat, FsNode, NodeId, Place, ShelfItem } from "./types.ts";
import { sortShelfItems } from "./sort.ts";
import { listDir } from "./vfs.ts";

export const GRID = 16;

export function seedDisplays(): Display[] {
  return [{ id: "display-1", name: "Primary Screen", width: 1440, height: 900, x: 0, y: 0, primary: true, scale: 1 }];
}

export const DISPLAY_PRESETS: Array<{
  id: DisplayPresetId;
  label: string;
  description: string;
  displays: Array<Omit<Display, "id">>;
}> = [
  {
    id: "single",
    label: "Single Screen",
    description: "One 1920×1080 display",
    displays: [{ name: "Primary Screen", width: 1920, height: 1080, x: 0, y: 0, primary: true, scale: 1 }],
  },
  {
    id: "laptop-external",
    label: "Laptop + External",
    description: "Laptop left, 2K monitor primary right",
    displays: [
      { name: "Laptop Screen", width: 1920, height: 1080, x: 0, y: 360, primary: false, scale: 1 },
      { name: "External 2K", width: 2560, height: 1440, x: 1920, y: 0, primary: true, scale: 1 },
    ],
  },
  {
    id: "dual-side",
    label: "Dual Side-by-Side",
    description: "Two 1920×1080 monitors",
    displays: [
      { name: "Display 1", width: 1920, height: 1080, x: 0, y: 0, primary: true, scale: 1 },
      { name: "Display 2", width: 1920, height: 1080, x: 1920, y: 0, primary: false, scale: 1 },
    ],
  },
  {
    id: "ultrawide",
    label: "Ultrawide",
    description: "One 3440×1440 display",
    displays: [{ name: "Ultrawide", width: 3440, height: 1440, x: 0, y: 0, primary: true, scale: 1 }],
  },
  {
    id: "uhd-4k",
    label: "4K UHD / TV",
    description: "One 3840×2160 display",
    displays: [{ name: "4K Display", width: 3840, height: 2160, x: 0, y: 0, primary: true, scale: 1 }],
  },
  {
    id: "dual-4k",
    label: "Dual 4K",
    description: "Two 3840×2160 monitors",
    displays: [
      { name: "Display 1 (4K)", width: 3840, height: 2160, x: 0, y: 0, primary: true, scale: 1 },
      { name: "Display 2 (4K)", width: 3840, height: 2160, x: 3840, y: 0, primary: false, scale: 1 },
    ],
  },
  {
    id: "uhd-8k",
    label: "8K UHD / TV",
    description: "One 7680×4320 display",
    displays: [{ name: "8K Display", width: 7680, height: 4320, x: 0, y: 0, primary: true, scale: 1 }],
  },
  {
    id: "triple",
    label: "Triple Monitors",
    description: "Left 1080p, Center 2K primary, Right 1080p",
    displays: [
      { name: "Left Display", width: 1920, height: 1080, x: -1920, y: 0, primary: false, scale: 1 },
      { name: "Center 2K", width: 2560, height: 1440, x: 0, y: 0, primary: true, scale: 1 },
      { name: "Right Display", width: 1920, height: 1080, x: 2560, y: 0, primary: false, scale: 1 },
    ],
  },
];

export function clampPlaceToDisplay(
  place: { x: number; y: number; w: number; h: number },
  display: { width: number; height: number },
  pad = 16,
): { x: number; y: number } {
  const maxX = Math.max(pad, display.width - place.w - pad);
  const maxY = Math.max(pad, display.height - place.h - pad);
  return {
    x: Math.min(maxX, Math.max(pad, Math.round(place.x))),
    y: Math.min(maxY, Math.max(pad, Math.round(place.y))),
  };
}

export function alignWithNeighbors(
  rect: { x: number; y: number; w: number; h: number },
  others: Array<{ x: number; y: number; w: number; h: number }>,
  threshold = 10,
  gap = 16,
): { x: number; y: number; snappedX: boolean; snappedY: boolean; guides: AlignGuide[] } {
  let bestDx = threshold + 1;
  let nextX = rect.x;
  let snappedX = false;
  let guideX: AlignGuide | null = null;

  let bestDy = threshold + 1;
  let nextY = rect.y;
  let snappedY = false;
  let guideY: AlignGuide | null = null;

  for (const other of others) {
    const xCandidates: Array<{ targetX: number; guidePos: number }> = [
      { targetX: other.x, guidePos: other.x },
      { targetX: other.x + other.w - rect.w, guidePos: other.x + other.w },
      { targetX: other.x + other.w + gap, guidePos: other.x + other.w + gap },
      { targetX: other.x - gap - rect.w, guidePos: other.x - gap },
    ];
    for (const c of xCandidates) {
      const dist = Math.abs(rect.x - c.targetX);
      if (dist <= threshold && dist < bestDx && c.targetX >= 0) {
        bestDx = dist;
        nextX = Math.round(c.targetX);
        snappedX = true;
        guideX = {
          axis: "x",
          pos: Math.round(c.guidePos),
          start: Math.min(rect.y, other.y),
          end: Math.max(rect.y + rect.h, other.y + other.h),
        };
      }
    }

    const yCandidates: Array<{ targetY: number; guidePos: number }> = [
      { targetY: other.y, guidePos: other.y },
      { targetY: other.y + other.h - rect.h, guidePos: other.y + other.h },
      { targetY: other.y + other.h + gap, guidePos: other.y + other.h + gap },
      { targetY: other.y - gap - rect.h, guidePos: other.y - gap },
    ];
    for (const c of yCandidates) {
      const dist = Math.abs(rect.y - c.targetY);
      if (dist <= threshold && dist < bestDy && c.targetY >= 0) {
        bestDy = dist;
        nextY = Math.round(c.targetY);
        snappedY = true;
        guideY = {
          axis: "y",
          pos: Math.round(c.guidePos),
          start: Math.min(rect.x, other.x),
          end: Math.max(rect.x + rect.w, other.x + other.w),
        };
      }
    }
  }

  const guides: AlignGuide[] = [];
  if (guideX) guides.push(guideX);
  if (guideY) guides.push(guideY);
  return { x: nextX, y: nextY, snappedX, snappedY, guides };
}

export function separate(
  x: number,
  y: number,
  w: number,
  h: number,
  others: Array<{ x: number; y: number; w: number; h: number }>,
  gap = 16,
  maxWidth = 3840,
): { x: number; y: number } {
  let nextX = x;
  let nextY = y;
  for (let step = 0; step < 12; step += 1) {
    const hit = others.find((other) => nextX < other.x + other.w + gap && nextX + w + gap > other.x && nextY < other.y + other.h + gap && nextY + h + gap > other.y);
    if (!hit) return { x: nextX, y: nextY };
    nextX = hit.x + hit.w + gap;
    if (nextX + w > maxWidth) {
      nextX = gap;
      nextY = hit.y + hit.h + gap;
    }
  }
  return { x: nextX, y: nextY };
}

export function snap(value: number, enabled: boolean, grid = GRID): number {
  const safe = Number.isFinite(value) ? value : 0;
  if (!enabled) return Math.max(0, Math.round(safe));
  return Math.max(0, Math.round(safe / grid) * grid);
}

export function insertId(ids: string[], fromId: string, toId: string): string[] {
  if (fromId === toId) return ids;
  const next = ids.filter((id) => id !== fromId);
  const index = next.indexOf(toId);
  if (index < 0) next.push(fromId);
  else next.splice(index, 0, fromId);
  return next;
}

export function orderedShelfItems(place: Place, nodes: FsNode[], stats?: Record<string, EntryStat>): ShelfItem[] {
  return sortShelfItems(place.items, nodes, place.sort, place.sortDir, place.order.shelf, stats);
}

export function sortPatch(place: Place, nodes: FsNode[], sort: Place["sort"]): Partial<Place> {
  if (sort !== "custom") return { sort };
  if (place.kind === "portal" && place.cwdId) {
    const ids = listDir(nodes, place.cwdId, place.sort, place.order?.[place.cwdId] ?? [], place.sortDir).map((node) => node.id);
    return { sort, order: { ...place.order, [place.cwdId]: ids } };
  }
  const items = orderedShelfItems(place, nodes);
  return { sort, items, order: { ...place.order, shelf: items.map((item) => item.id) } };
}

export function newPlace(kind: Place["kind"], index: number, displayId: string, rootId: NodeId | null = null): Place {
  const title = kind === "apps" ? "Apps" : kind === "portal" ? "Folder" : "Pinboard";
  const w = kind === "portal" ? 340 : kind === "apps" ? 320 : 300;
  const h = kind === "portal" ? 420 : kind === "apps" ? 260 : 280;
  return {
    id: `place-${kind}-${index}-${Math.random().toString(16).slice(2, 8)}`,
    title,
    kind,
    displayId,
    x: snap(24 + index * GRID, true),
    y: snap(24 + index * GRID, true),
    w,
    h,
    collapsed: false,
    view: "icons",
    sort: "name",
    tint: "none",
    order: {},
    rootId,
    cwdId: rootId,
    items: [],
    location: "",
    ...(kind === "apps" ? { apps: [] } : {}),
  };
}
