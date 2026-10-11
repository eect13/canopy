import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { FileArchive, FileText, Film, Folder, Image, Music, Package } from "lucide-react";
import { readFolder, type DiskEntry } from "@/lib/canopy/autostart";
import { insertId } from "@/lib/canopy/layout";
import { isDiskPath, joinDisk } from "@/lib/canopy/paths";
import type { FsNode, Place, SortKey } from "@/lib/canopy/types";
import { useCanopy } from "@/lib/canopy/store";
import { iconClass } from "@/lib/canopy/format";
import { extOf, listDir, nodeById, pathOf } from "@/lib/canopy/vfs";

function TypeIcon({ node, box }: { node: FsNode; box: string }) {
  if (node.kind === "dir") return <Folder className={box + " text-accent"} />;
  const ext = extOf(node.name);
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "heic", "avif"].includes(ext)) return <Image className={box} />;
  if (["mp4", "mov", "mkv", "webm", "avi"].includes(ext)) return <Film className={box} />;
  if (["mp3", "flac", "wav", "m4a", "ogg"].includes(ext)) return <Music className={box} />;
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return <FileArchive className={box} />;
  if (["exe", "msi", "dmg", "pkg"].includes(ext)) return <Package className={box} />;
  return <FileText className={box} />;
}

function sortDisk(entries: DiskEntry[], sort: SortKey): DiskEntry[] {
  const byName = (a: DiskEntry, b: DiskEntry) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  const dirs = entries.filter((entry) => entry.kind === "dir").sort(byName);
  const files = entries.filter((entry) => entry.kind !== "dir").sort((a, b) => {
    if (sort === "size") return b.size - a.size || byName(a, b);
    if (sort === "modified") return b.mtime - a.mtime || byName(a, b);
    if (sort === "type") return extOf(a.name).localeCompare(extOf(b.name)) || byName(a, b);
    return byName(a, b);
  });
  return [...dirs, ...files];
}

function DiskPortal({ place }: { place: Place }) {
  const [entries, setEntries] = useState<DiskEntry[] | null>(null);
  const [error, setError] = useState("");
  const query = useCanopy((state) => state.query).trim().toLowerCase();
  const iconSize = useCanopy((state) => state.iconSize);
  const box = iconClass(iconSize);
  const grid = iconSize === "small" ? "grid-cols-6" : iconSize === "large" ? "grid-cols-2" : "grid-cols-4";
  const leaf = place.location.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean).at(-1);
  const showPath = !!leaf && leaf !== place.title;

  useEffect(() => {
    let cancel = false;
    setEntries(null);
    setError("");
    readFolder(place.location).then(
      (rows) => {
        if (!cancel) setEntries(rows);
      },
      (err: unknown) => {
        if (!cancel) setError(err instanceof Error ? err.message : "Could not read that folder.");
      },
    );
    return () => {
      cancel = true;
    };
  }, [place.location]);

  if (error) return <p className="px-3 py-4 text-sm text-muted">{error}</p>;
  if (!entries) return <p className="px-3 py-4 text-sm text-muted">Reading folder…</p>;
  const shown = sortDisk(
    query ? entries.filter((entry) => entry.name.toLowerCase().includes(query)) : entries,
    place.sort,
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showPath && <p className="truncate px-3 pt-1 text-xs text-muted">{place.location}</p>}
      <div className={place.view === "icons" ? "grid min-h-0 flex-1 content-start gap-1 overflow-auto px-2 pb-2 " + grid : "min-h-0 flex-1 overflow-auto px-1 pb-2"}>
        {shown.length === 0 && <p className="col-span-full px-2 py-2 text-sm text-muted">{entries.length === 0 ? "Empty folder." : "Nothing matches."}</p>}
        {shown.map((entry) => {
          const node: FsNode = { id: entry.name, parentId: null, name: entry.name, kind: entry.kind, size: entry.size, mtime: entry.mtime };
          return (
            <div key={entry.name}>
              <button
                type="button"
                className={
                  place.view === "icons"
                    ? "flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-xs hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent"
                    : "flex h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent"
                }
                onClick={() => {
                  if (entry.kind === "dir") useCanopy.getState().setLocation(place.id, joinDisk(place.location, entry.name));
                  else useCanopy.setState({ status: joinDisk(place.location, entry.name), selectedId: null });
                }}
              >
                <TypeIcon node={node} box={box} />
                <span className={place.view === "icons" ? "line-clamp-2 w-full break-all" : "truncate"}>{entry.name}</span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PortalView({ place }: { place: Place }) {
  if (isDiskPath(place.location)) return <DiskPortal place={place} />;
  const nodes = useCanopy((state) => state.nodes);
  const selectedId = useCanopy((state) => state.selectedId);
  const root = place.rootId ? nodeById(nodes, place.rootId) : undefined;
  const cwd = (place.cwdId && nodeById(nodes, place.cwdId)) || root;
  const query = useCanopy((state) => state.query).trim().toLowerCase();
  const entries = cwd && cwd.kind === "dir" ? listDir(nodes, cwd.id, place.sort, place.order?.[cwd.id] ?? []) : [];
  const shown = query ? entries.filter((entry) => entry.name.toLowerCase().includes(query)) : entries;
  const iconSize = useCanopy((state) => state.iconSize);
  const box = iconClass(iconSize);
  const grid = iconSize === "small" ? "grid-cols-6" : iconSize === "large" ? "grid-cols-2" : "grid-cols-4";
  const [overId, setOverId] = useState<string | null>(null);
  const dragged = useRef(false);
  const path = cwd ? pathOf(nodes, cwd.id) : "";
  const showPath = !!cwd && !!root && (cwd.id !== root.id || path.split("/").at(-1) !== place.title);

  function reorder(fromId: string, toId: string) {
    if (!cwd) return;
    const ids = insertId(
      entries.map((entry) => entry.id),
      fromId,
      toId,
    );
    useCanopy.getState().updatePlace(place.id, { sort: "custom", order: { ...place.order, [cwd.id]: ids } });
  }

  function startDrag(event: ReactPointerEvent, entryId: string) {
    if (event.button !== 0 || query) return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    dragged.current = false;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 6) return;
      dragged.current = true;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const hit = under?.closest("[data-entry-id]")?.getAttribute("data-entry-id") ?? null;
      const placeId = under?.closest("[data-place-id]")?.getAttribute("data-place-id");
      setOverId(placeId === place.id ? hit : null);
      useCanopy.getState().setDropTarget(placeId && placeId !== place.id ? placeId : null);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setOverId(null);
      useCanopy.getState().setDropTarget(null);
      if (!dragged.current) return;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const hit = under?.closest("[data-entry-id]")?.getAttribute("data-entry-id");
      const placeId = under?.closest("[data-place-id]")?.getAttribute("data-place-id");
      if (placeId && placeId !== place.id) {
        useCanopy.getState().dropOnPlace(entryId, placeId);
        return;
      }
      if (hit && hit !== entryId && placeId === place.id) reorder(entryId, hit);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  if (!root || root.kind !== "dir") {
    return <p className="px-3 py-4 text-sm text-muted">This portal is not pointed at a folder.</p>;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showPath && <p className="truncate px-3 pt-1 text-xs text-muted">{path}</p>}
      <div className={place.view === "icons" ? "grid min-h-0 flex-1 content-start gap-1 overflow-auto px-2 pb-2 " + grid : "min-h-0 flex-1 overflow-auto px-1 pb-2"}>
        {shown.length === 0 && <p className="col-span-full px-2 py-2 text-sm text-muted">{entries.length === 0 ? "Empty folder." : "Nothing matches."}</p>}
        {shown.map((entry) => (
          <div key={entry.id} data-entry-id={entry.id} className={overId === entry.id ? "rounded-lg bg-accent/15" : ""}>
            <button
              type="button"
              className={
                (place.view === "icons"
                  ? "flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-xs hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent"
                  : "flex h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent") +
                (selectedId === entry.id ? " bg-accent/15" : "")
              }
              onClick={() => {
                if (dragged.current) return;
                if (entry.kind === "dir") useCanopy.getState().setCwd(place.id, entry.id);
                else useCanopy.getState().select(entry.id);
              }}
              onPointerDown={(event) => startDrag(event, entry.id)}
            >
              <TypeIcon node={entry} box={box} />
              <span className={place.view === "icons" ? "line-clamp-2 w-full break-all" : "truncate"}>{entry.name}</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
