import type { FsNode, NodeId, SortKey } from "./types.ts";

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  if (i <= 0) return "";
  return name.slice(i + 1).toLowerCase();
}

export function nodeById(nodes: FsNode[], id: NodeId): FsNode | undefined {
  return nodes.find((node) => node.id === id);
}

export function childrenOf(nodes: FsNode[], parentId: NodeId | null): FsNode[] {
  return nodes.filter((node) => node.parentId === parentId);
}

export function pathSegments(nodes: FsNode[], id: NodeId): FsNode[] {
  const out: FsNode[] = [];
  const seen = new Set<string>();
  let current = nodeById(nodes, id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    out.push(current);
    current = current.parentId ? nodeById(nodes, current.parentId) : undefined;
  }
  return out.reverse();
}

export function pathOf(nodes: FsNode[], id: NodeId): string {
  return pathSegments(nodes, id)
    .map((node) => node.name)
    .join("/");
}

export function roots(nodes: FsNode[]): FsNode[] {
  return childrenOf(nodes, null).filter((node) => node.kind === "dir");
}

export function findChild(nodes: FsNode[], parentId: NodeId | null, name: string): FsNode | undefined {
  return childrenOf(nodes, parentId).find((node) => node.name === name);
}

export function uniqueName(nodes: FsNode[], parentId: NodeId | null, name: string): string {
  if (!findChild(nodes, parentId, name)) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const suffix = dot > 0 ? name.slice(dot) : "";
  let n = 2;
  while (findChild(nodes, parentId, `${stem} (${n})${suffix}`)) n += 1;
  return `${stem} (${n})${suffix}`;
}

export function listDir(nodes: FsNode[], dirId: NodeId, sort: SortKey, order: string[] = []): FsNode[] {
  const items = childrenOf(nodes, dirId);
  if (sort === "custom") {
    const rank = new Map(order.map((id, index) => [id, index]));
    return [...items].sort((a, b) => {
      const left = rank.has(a.id) ? rank.get(a.id)! : order.length;
      const right = rank.has(b.id) ? rank.get(b.id)! : order.length;
      if (left !== right) return left - right;
      if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }
  const dirs = items.filter((item) => item.kind === "dir").sort((a, b) => a.name.localeCompare(b.name));
  const files = items.filter((item) => item.kind === "file");
  const cmp = (a: FsNode, b: FsNode) => {
    if (sort === "size") return b.size - a.size || a.name.localeCompare(b.name);
    if (sort === "modified") return b.mtime - a.mtime || a.name.localeCompare(b.name);
    if (sort === "type") return extOf(a.name).localeCompare(extOf(b.name)) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  };
  return [...dirs, ...files.sort(cmp)];
}

export function ensureDir(
  nodes: FsNode[],
  parentId: NodeId,
  parts: string[],
  now: number,
  idFactory: () => string,
): { nodes: FsNode[]; id: NodeId } {
  let current = parentId;
  let next = nodes;
  for (const part of parts) {
    if (!part || part === "." || part === "..") continue;
    const existing = findChild(next, current, part);
    if (existing?.kind === "dir") {
      current = existing.id;
      continue;
    }
    const name = existing ? uniqueName(next, current, part) : part;
    const id = idFactory();
    next = [...next, { id, parentId: current, name, kind: "dir", size: 0, mtime: now }];
    current = id;
  }
  return { nodes: next, id: current };
}

export function ensurePath(nodes: FsNode[], parts: string[], now: number, idFactory: () => string): { nodes: FsNode[]; id: NodeId | null } {
  let parent: NodeId | null = null;
  let next = nodes;
  let current: NodeId | null = null;
  for (const part of parts) {
    if (!part || part === "." || part === "..") continue;
    const existing = findChild(next, parent, part);
    if (existing?.kind === "dir") {
      current = existing.id;
      parent = existing.id;
      continue;
    }
    const name = existing ? uniqueName(next, parent, part) : part;
    const id = idFactory();
    next = [...next, { id, parentId: parent, name, kind: "dir", size: 0, mtime: now }];
    current = id;
    parent = id;
  }
  return { nodes: next, id: current };
}

export function moveNode(nodes: FsNode[], id: NodeId, newParentId: NodeId): FsNode[] {
  const node = nodeById(nodes, id);
  if (!node || node.id === newParentId) return nodes;
  if (node.kind === "dir" && isInside(nodes, newParentId, node.id)) return nodes;
  const name = uniqueName(nodes.filter((item) => item.id !== id), newParentId, node.name);
  return nodes.map((item) => (item.id === id ? { ...item, parentId: newParentId, name } : item));
}

export function moveFile(nodes: FsNode[], id: NodeId, newParentId: NodeId, restoreName?: string): FsNode[] {
  const node = nodeById(nodes, id);
  if (!node || node.kind !== "file") return nodes;
  if (restoreName && restoreName !== node.name) {
    nodes = nodes.map((item) => (item.id === id ? { ...item, name: restoreName } : item));
  }
  return moveNode(nodes, id, newParentId);
}

export function addNode(nodes: FsNode[], node: FsNode): FsNode[] {
  const name = uniqueName(nodes, node.parentId, node.name);
  return [...nodes, { ...node, name }];
}

export function isInside(nodes: FsNode[], id: NodeId, ancestorId: NodeId): boolean {
  return pathSegments(nodes, id).some((node) => node.id === ancestorId);
}
