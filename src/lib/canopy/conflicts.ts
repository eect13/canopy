import type { Display, FsNode, Organizer, Place } from "./types.ts";

export type Conflict = {
  id: string;
  kind: "layout" | "rule";
  message: string;
};

function box(place: Place): { x: number; y: number; w: number; h: number } {
  return { x: place.x, y: place.y, w: place.w, h: place.collapsed ? 44 : place.h };
}

function hits(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function deskConflicts(places: Place[], display: Display, nodes: FsNode[], organizer: Organizer): Conflict[] {
  const here = places.filter((place) => place.displayId === display.id);
  const found: Conflict[] = [];
  for (let i = 0; i < here.length; i += 1) {
    const place = here[i];
    const rect = box(place);
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > display.width || rect.y + rect.h > display.height) {
      found.push({ id: `edge-${place.id}`, kind: "layout", message: `${place.title} sits past ${display.name}.` });
    }
    for (let j = i + 1; j < here.length; j += 1) {
      const other = here[j];
      if (hits(rect, box(other))) {
        found.push({ id: `overlap-${place.id}-${other.id}`, kind: "layout", message: `${place.title} overlaps ${other.title}.` });
      }
    }
  }
  const byRoot = new Map<string, Place[]>();
  for (const place of here) {
    if (place.kind !== "portal" || !place.rootId) continue;
    const group = byRoot.get(place.rootId) ?? [];
    group.push(place);
    byRoot.set(place.rootId, group);
  }
  for (const [rootId, group] of byRoot) {
    if (group.length < 2) continue;
    const folder = nodes.find((node) => node.id === rootId)?.name ?? "a folder";
    found.push({ id: `portals-${rootId}`, kind: "layout", message: `${group.length} panels point to ${folder}.` });
  }
  for (const rule of organizer.rules) {
    if (!rule.enabled) continue;
    const dest = rule.dest.trim();
    if (!dest) {
      found.push({ id: `rule-empty-${rule.id}`, kind: "rule", message: `${rule.name} has no destination.` });
      continue;
    }
    const body = dest.replaceAll("{watch}", "");
    if (body.replaceAll("/", "").replaceAll("\\", "").trim() === "") {
      found.push({ id: `rule-watch-${rule.id}`, kind: "rule", message: `${rule.name} sorts back into the watched folder.` });
    }
  }
  return found;
}
