import type { Display, FsNode, NodeId, Place, ShelfItem } from "./types.ts";
import { extOf, listDir, nodeById } from "./vfs.ts";

export const GRID = 16;

export function seedDisplays(): Display[] {
  return [{ id: "display-1", name: "Screen", width: 1440, height: 900 }];
}

export function separate(x: number, y: number, w: number, h: number, others: Array<{ x: number; y: number; w: number; h: number }>, gap = 16): { x: number; y: number } {
  let nextX = x;
  let nextY = y;
  for (let step = 0; step < 8; step += 1) {
    const hit = others.find((other) => nextX < other.x + other.w + gap && nextX + w + gap > other.x && nextY < other.y + other.h + gap && nextY + h + gap > other.y);
    if (!hit) return { x: nextX, y: nextY };
    nextX = hit.x + hit.w + gap;
    if (nextX > 1600) {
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

export function orderedShelfItems(place: Place, nodes: FsNode[]): ShelfItem[] {
  const items = place.items;
  if (place.sort === "custom") {
    const rank = new Map((place.order.shelf ?? items.map((item) => item.id)).map((id, index) => [id, index]));
    return [...items].sort((a, b) => (rank.get(a.id) ?? items.length) - (rank.get(b.id) ?? items.length));
  }
  const notes = items.filter((item) => item.type === "note");
  const pins = items.filter((item) => item.type === "pin");
  const sortedPins = [...pins].sort((a, b) => {
    const left = a.type === "pin" ? nodeById(nodes, a.nodeId) : undefined;
    const right = b.type === "pin" ? nodeById(nodes, b.nodeId) : undefined;
    const leftName = left?.name ?? "";
    const rightName = right?.name ?? "";
    if (place.sort === "size") return (right?.size ?? 0) - (left?.size ?? 0) || leftName.localeCompare(rightName);
    if (place.sort === "modified") return (right?.mtime ?? 0) - (left?.mtime ?? 0) || leftName.localeCompare(rightName);
    if (place.sort === "type") return extOf(leftName).localeCompare(extOf(rightName)) || leftName.localeCompare(rightName);
    return leftName.localeCompare(rightName);
  });
  return [...notes, ...sortedPins];
}

export function sortPatch(place: Place, nodes: FsNode[], sort: Place["sort"]): Partial<Place> {
  if (sort !== "custom") return { sort };
  if (place.kind === "portal" && place.cwdId) {
    const ids = listDir(nodes, place.cwdId, place.sort, place.order?.[place.cwdId] ?? []).map((node) => node.id);
    return { sort, order: { ...place.order, [place.cwdId]: ids } };
  }
  const items = orderedShelfItems(place, nodes);
  return { sort, items, order: { ...place.order, shelf: items.map((item) => item.id) } };
}

export function newPlace(kind: Place["kind"], index: number, displayId: string, rootId: NodeId | null = null): Place {
  return {
    id: `place-${kind}-${index}-${Math.random().toString(16).slice(2, 8)}`,
    title: kind === "portal" ? "Portal" : "Shelf",
    kind,
    displayId,
    x: snap(24 + index * GRID, true),
    y: snap(24 + index * GRID, true),
    w: kind === "portal" ? 340 : 300,
    h: kind === "portal" ? 420 : 280,
    collapsed: false,
    view: "icons",
    sort: "name",
    tint: "none",
    order: {},
    rootId,
    cwdId: rootId,
    items: [],
    location: "",
  };
}
