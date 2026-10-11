import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { FileArchive, FileText, Film, Folder, GripVertical, Image, Music, Package, X } from "lucide-react";
import { insertId, orderedShelfItems } from "@/lib/canopy/layout";
import type { FsNode, Place, ShelfItem } from "@/lib/canopy/types";
import { useCanopy } from "@/lib/canopy/store";
import { iconClass } from "@/lib/canopy/format";
import { extOf, nodeById } from "@/lib/canopy/vfs";

function ItemIcon({ node, box }: { node: FsNode | undefined; box: string }) {
  if (!node) return <FileText className={box} />;
  if (node.kind === "dir") return <Folder className={box + " text-accent"} />;
  const ext = extOf(node.name);
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return <Image className={box} />;
  if (["mp4", "mov", "mkv", "webm"].includes(ext)) return <Film className={box} />;
  if (["mp3", "flac", "wav"].includes(ext)) return <Music className={box} />;
  if (["zip", "rar", "7z"].includes(ext)) return <FileArchive className={box} />;
  if (["exe", "msi"].includes(ext)) return <Package className={box} />;
  return <FileText className={box} />;
}

export function ShelfView({ place }: { place: Place }) {
  const nodes = useCanopy((state) => state.nodes);
  const iconSize = useCanopy((state) => state.iconSize);
  const box = iconClass(iconSize);
  const grid = iconSize === "small" ? "grid-cols-6" : iconSize === "large" ? "grid-cols-2" : "grid-cols-3";
  const query = useCanopy((state) => state.query).trim().toLowerCase();
  const [overId, setOverId] = useState<string | null>(null);
  const ordered = orderedShelfItems(place, nodes).filter((item) => {
    if (!query) return true;
    if (item.type === "note") return item.body.toLowerCase().includes(query);
    return (nodeById(nodes, item.nodeId)?.name ?? "").toLowerCase().includes(query);
  });

  function reorder(fromId: string, toId: string) {
    const ids = insertId(
      ordered.map((item) => item.id),
      fromId,
      toId,
    );
    const byId = new Map(place.items.map((item) => [item.id, item]));
    const items = ids.map((id) => byId.get(id)).filter((item): item is ShelfItem => !!item);
    const rest = place.items.filter((item) => !ids.includes(item.id));
    useCanopy.getState().updatePlace(place.id, { sort: "custom", items: [...items, ...rest], order: { ...place.order, shelf: [...ids, ...rest.map((item) => item.id)] } });
  }

  function startDrag(event: ReactPointerEvent, itemId: string) {
    if (event.button !== 0 || query) return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    let dragged = false;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 6) return;
      dragged = true;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const hit = under?.closest("[data-entry-id]")?.getAttribute("data-entry-id") ?? null;
      const placeId = under?.closest("[data-place-id]")?.getAttribute("data-place-id");
      setOverId(placeId === place.id ? hit : null);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setOverId(null);
      if (!dragged) return;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const hit = under?.closest("[data-entry-id]")?.getAttribute("data-entry-id");
      const placeId = under?.closest("[data-place-id]")?.getAttribute("data-place-id");
      if (hit && hit !== itemId && placeId === place.id) reorder(itemId, hit);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto px-2 pb-2">
      {ordered.length === 0 && <p className="px-1 py-2 text-sm text-muted">{place.items.length === 0 ? "Empty shelf." : "Nothing matches."}</p>}
      <div className={place.view === "icons" ? "grid content-start gap-1 " + grid : "flex flex-col"}>
        {ordered.map((item) => {
          const node = item.type === "pin" ? nodeById(nodes, item.nodeId) : undefined;
          const label = item.type === "note" ? item.body || "Note" : (node?.name ?? "Missing file");
          return (
            <div key={item.id} data-entry-id={item.id} className={(overId === item.id ? "rounded-lg bg-accent/15 " : "") + (item.type === "note" ? "flex items-start gap-1" : "")}>
              {item.type === "note" && (
                <button
                  type="button"
                  aria-label="Reorder note"
                  className="mt-1 grid size-8 shrink-0 cursor-grab place-items-center rounded-md text-muted hover:bg-fg/10 active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-accent"
                  onPointerDown={(event) => startDrag(event, item.id)}
                >
                  <GripVertical className="size-4" />
                </button>
              )}
              {item.type === "note" ? (
                <>
                  <textarea
                    value={item.body}
                    rows={2}
                    aria-label="Note"
                    onChange={(event) => useCanopy.getState().writeNote(place.id, item.id, event.target.value)}
                    onPointerDown={(event) => event.stopPropagation()}
                    className="mb-1 min-w-0 flex-1 resize-none bg-transparent px-1 text-sm outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Remove note"
                    className="mt-1 grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-fg/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
                    onClick={() => useCanopy.getState().removeItem(place.id, item.id)}
                  >
                    <X className="size-3.5" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={
                    place.view === "icons"
                      ? "flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-xs hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent"
                      : "flex h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent"
                  }
                  onClick={() => node && useCanopy.getState().select(node.id)}
                  onPointerDown={(event) => startDrag(event, item.id)}
                >
                  <ItemIcon node={node} box={box} />
                  <span className={place.view === "icons" ? "line-clamp-2 w-full break-all" : "truncate"}>{label}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
