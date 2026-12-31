import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, FileText, GripVertical, X } from "lucide-react";
import { insertId, orderedShelfItems } from "@/lib/canopy/layout";
import { effectiveSortDir, sortArrow } from "@/lib/canopy/sort";
import { useEntryStats } from "@/lib/canopy/statCache";
import type { Place, ShelfItem, SortKey } from "@/lib/canopy/types";
import { useCanopy } from "@/lib/canopy/store";
import { iconClass, iconGridGapClass, iconGridStyle, iconLabelClass } from "@/lib/canopy/format";
import { nodeById, pathOf } from "@/lib/canopy/vfs";
import { openPath, revealInExplorer, runAsAdmin, runningInWindowsApp, showFileProperties, showShellContextMenu } from "@/lib/canopy/windows";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { FileIcon } from "./FileIcon";
import { scrollFadeMaskStyle, useScrollOverflow } from "./useScrollOverflow";

export function ShelfView({ place }: { place: Place }) {
  const nodes = useCanopy((state) => state.nodes);
  const iconSize = useCanopy((state) => state.iconSize);
  const appearance = useCanopy((state) => state.appearance);
  const labelCls = iconLabelClass(appearance);
  const box = iconClass(iconSize);
  const query = useCanopy((state) => state.query).trim().toLowerCase();
  const singleClickOpen = useCanopy((state) => state.singleClickOpen);
  const diskVersion = useCanopy((state) => state.diskVersion);
  const [overId, setOverId] = useState<string | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ itemId: string; path: string; name: string; kind: "file" | "dir" } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; item: ShelfItem } | null>(null);
  const [bgMenu, setBgMenu] = useState<{ x: number; y: number } | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const shelfOverflow = useScrollOverflow(
    scrollRef,
    `${place.items.length}:${place.view}:${iconSize}:${appearance.gridDensity}:${place.w}:${place.h}:${query}`,
  );

  useEffect(() => {
    if (!renaming) return;
    const el = renameInputRef.current;
    if (!el) return;
    el.focus();
    if (renaming.kind === "file") {
      const dot = renaming.name.lastIndexOf(".");
      el.setSelectionRange(0, dot > 0 ? dot : renaming.name.length);
    } else {
      el.select();
    }
  }, [renaming]);

  function beginPinRename(item: Extract<ShelfItem, { type: "diskPin" }>) {
    setRenaming({ itemId: item.id, path: item.path, name: item.name, kind: item.kind });
    setRenameDraft(item.name);
  }

  function commitPinRename() {
    if (!renaming) return;
    const trimmed = renameDraft.trim();
    const { path, name } = renaming;
    setRenaming(null);
    if (!trimmed || trimmed === name) return;
    void useCanopy.getState().renameDiskItem(path, trimmed);
  }
  const needsStats = place.sort === "size" || place.sort === "modified";
  const diskPinPaths = needsStats
    ? place.items.filter((i): i is Extract<ShelfItem, { type: "diskPin" }> => i.type === "diskPin").map((i) => i.path)
    : [];
  const stats = useEntryStats(diskPinPaths, needsStats, diskVersion);
  const effDir = effectiveSortDir(place.sort, place.sortDir);
  const ordered = orderedShelfItems(place, nodes, stats).filter((item) => {
    if (!query) return true;
    if (item.type === "note") return item.body.toLowerCase().includes(query);
    if (item.type === "diskPin") return item.name.toLowerCase().includes(query);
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
    const cancel = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      setOverId(null);
    };
    const up = (ev: PointerEvent) => {
      cancel();
      if (!dragged) return;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const hit = under?.closest("[data-entry-id]")?.getAttribute("data-entry-id");
      const placeId = under?.closest("[data-place-id]")?.getAttribute("data-place-id");
      if (hit && hit !== itemId && placeId === place.id) reorder(itemId, hit);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  }

  return (
    <div
      tabIndex={-1}
      onKeyDown={(event) => {
        if (renaming || !selectedPinId) return;
        const target = event.target as HTMLElement;
        if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;
        const pin = ordered.find((i) => i.id === selectedPinId && i.type === "diskPin");
        if (!pin || pin.type !== "diskPin") return;
        if (event.key === "Enter" && runningInWindowsApp()) {
          event.preventDefault();
          void openPath(pin.path).catch((err: unknown) => {
            useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open that item." });
          });
        } else if (event.key === "F2") {
          event.preventDefault();
          beginPinRename(pin);
        } else if (event.key === "Delete" && runningInWindowsApp()) {
          event.preventDefault();
          void useCanopy.getState().recycleDiskPaths([pin.path]).then((ok) => {
            if (ok) useCanopy.getState().removeItem(place.id, pin.id);
          });
        }
      }}
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest("[data-entry-id], textarea, input, button")) return;
        event.preventDefault();
        event.stopPropagation();
        setCtxMenu(null);
        setBgMenu({ x: event.clientX, y: event.clientY });
      }}
      ref={scrollRef}
      className="canopy-scroll canopy-scroll-gutter min-h-0 flex-1 overflow-y-auto overflow-x-hidden pl-2 pr-2.5 pt-1.5 pb-6 outline-none"
      style={scrollFadeMaskStyle(shelfOverflow.top, shelfOverflow.bottom)}
    >
      {ordered.length === 0 && (
        <div className="flex flex-col items-start gap-2 px-1 py-2 text-xs text-muted">
          <p>{place.items.length === 0 ? "Empty pinboard — right-click or add a note." : "Nothing matches."}</p>
          {place.items.length === 0 && (
            <button
              type="button"
              onClick={() => useCanopy.getState().addNote(place.id)}
              className="rounded-md border border-line bg-bg/50 px-2.5 py-1 text-xs text-fg hover:bg-fg/10"
            >
              Add note
            </button>
          )}
        </div>
      )}
      <div
        className={place.view === "icons" ? `grid content-start ${iconGridGapClass(appearance.gridDensity)}` : "flex flex-col"}
        style={place.view === "icons" ? iconGridStyle(iconSize, appearance.gridDensity) : undefined}
      >
        {ordered.map((item) => {
          if (item.type === "note") {
            return (
              <div
                key={item.id}
                data-entry-id={item.id}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setCtxMenu({ x: event.clientX, y: event.clientY, item });
                }}
                className={(overId === item.id ? "rounded-lg bg-accent/15 " : "") + "flex items-start gap-1"}
              >
                <button
                  type="button"
                  aria-label="Reorder note"
                  className="mt-1 grid size-8 shrink-0 cursor-grab place-items-center rounded-md text-muted hover:bg-fg/10 active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-accent"
                  onPointerDown={(event) => startDrag(event, item.id)}
                >
                  <GripVertical className="size-4" />
                </button>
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
              </div>
            );
          }

          if (item.type === "diskPin") {
            const isRenaming = renaming?.itemId === item.id;
            const isSelected = selectedPinId === item.id;
            return (
              <div key={item.id} data-entry-id={item.id} className={(overId === item.id ? "rounded-lg bg-accent/15 " : "") + "group relative"}>
                <button
                  type="button"
                  title={item.name}
                  className={
                    (place.view === "icons"
                      ? "flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-xs hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent"
                      : "flex h-10 w-full items-center gap-2 rounded-lg px-2 pr-8 text-left text-sm hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent") +
                    (isSelected ? " bg-accent/20 ring-1 ring-accent/50" : "")
                  }
                  onPointerDown={(event) => {
                    if (isRenaming) return;
                    startDrag(event, item.id);
                  }}
                  onClick={() => {
                    setSelectedPinId(item.id);
                    useCanopy.getState().selectDisk({ path: item.path, name: item.name, kind: item.kind, size: 0, mtime: 0 });
                    if (singleClickOpen && runningInWindowsApp()) {
                      void openPath(item.path).catch((err: unknown) => {
                        useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open that file." });
                      });
                    }
                  }}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    if (singleClickOpen || !runningInWindowsApp()) return;
                    void openPath(item.path).catch((err: unknown) => {
                      useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open that file." });
                    });
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setSelectedPinId(item.id);
                    if (runningInWindowsApp()) {
                      const fx = event.clientX;
                      const fy = event.clientY;
                      void showShellContextMenu({
                        kind: "item",
                        path: item.path,
                        placement: "bottom",
                        canopyItems: [{ id: "unpin", label: "Unpin from Pinboard" }],
                      }).then(
                        (res) => {
                          if (!res) {
                            setCtxMenu({ x: fx, y: fy, item });
                            return;
                          }
                          if (res.outcome === "rename") {
                            beginPinRename(item);
                          } else if (res.outcome === "canopy" && res.canopyId === "unpin") {
                            useCanopy.getState().removeItem(place.id, item.id);
                          } else if (res.outcome === "shell") {
                            useCanopy.getState().bumpDisk();
                          }
                        },
                        () => setCtxMenu({ x: fx, y: fy, item }),
                      );
                      return;
                    }
                    setCtxMenu({ x: event.clientX, y: event.clientY, item });
                  }}
                >
                  <FileIcon kind={item.kind} name={item.name} box={box} diskPath={item.path} />
                  {isRenaming ? (
                    <input
                      ref={renameInputRef}
                      aria-label="Rename pinned item"
                      value={renameDraft}
                      onClick={(event) => event.stopPropagation()}
                      onDoubleClick={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                      onChange={(event) => setRenameDraft(event.target.value)}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === "Enter") commitPinRename();
                        else if (event.key === "Escape") setRenaming(null);
                      }}
                      onBlur={commitPinRename}
                      className="w-full min-w-0 rounded-sm border border-accent bg-bg px-1 py-0.5 text-center text-xs text-fg outline-none"
                    />
                  ) : (
                    <span className={place.view === "icons" ? labelCls : "truncate"}>{item.name}</span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Unpin ${item.name}`}
                  title="Unpin"
                  className="absolute top-1 right-1 grid size-6 place-items-center rounded-md bg-bg/75 text-muted opacity-0 transition-opacity hover:text-fg focus-visible:opacity-100 group-hover:opacity-100"
                  onClick={(event) => {
                    event.stopPropagation();
                    useCanopy.getState().removeItem(place.id, item.id);
                  }}
                >
                  <X className="size-3" />
                </button>
              </div>
            );
          }

          const node = nodeById(nodes, item.nodeId);
          const label = node?.name ?? "Missing file";
          return (
            <div key={item.id} data-entry-id={item.id} className={(overId === item.id ? "rounded-lg bg-accent/15 " : "") + "group relative"}>
              <button
                type="button"
                title={label}
                className={
                  place.view === "icons"
                    ? "flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-xs hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent"
                    : "flex h-10 w-full items-center gap-2 rounded-lg px-2 pr-8 text-left text-sm hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent"
                }
                onClick={() => node && useCanopy.getState().select(node.id)}
                onPointerDown={(event) => startDrag(event, item.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setCtxMenu({ x: event.clientX, y: event.clientY, item });
                }}
              >
                {node ? <FileIcon kind={node.kind} name={node.name} box={box} /> : <FileText className={box} />}
                <span className={place.view === "icons" ? labelCls : "truncate"}>{label}</span>
              </button>
              <button
                type="button"
                aria-label={`Unpin ${label}`}
                title="Unpin"
                className="absolute top-1 right-1 grid size-6 place-items-center rounded-md bg-bg/75 text-muted opacity-0 transition-opacity hover:text-fg focus-visible:opacity-100 group-hover:opacity-100"
                onClick={(event) => {
                  event.stopPropagation();
                  useCanopy.getState().removeItem(place.id, item.id);
                }}
              >
                <X className="size-3" />
              </button>
            </div>
          );
        })}
      </div>
      {shelfOverflow.bottom && (
        <div className="pointer-events-none absolute inset-x-0 bottom-1 z-20 flex justify-center" aria-hidden="true">
          <span className="grid size-4 place-items-center rounded-full border border-white/12 bg-bg/75 text-fg/70 shadow-sm">
            <ChevronDown className="size-3" />
          </span>
        </div>
      )}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={(() => {
            const item = ctxMenu.item;
            if (item.type === "note") {
              return [
                { type: "label", text: "Note" },
                { type: "item", label: "Remove note", danger: true, onSelect: () => useCanopy.getState().removeItem(place.id, item.id) },
              ] as ContextMenuItem[];
            }
            if (item.type === "diskPin") {
              return [
                ...(runningInWindowsApp()
                  ? [
                      { type: "item" as const, label: "Open", onSelect: () => void openPath(item.path) },
                      ...(item.kind === "file" && /\.(exe|lnk|bat|cmd|msi|ps1)$/i.test(item.name)
                        ? [
                            {
                              type: "item" as const,
                              label: "Run as Administrator",
                              onSelect: () =>
                                void runAsAdmin(item.path).catch((err: unknown) => {
                                  useCanopy.setState({ status: err instanceof Error ? err.message : "Could not launch as Administrator." });
                                }),
                            },
                          ]
                        : []),
                      { type: "item" as const, label: "Show in File Explorer", onSelect: () => void revealInExplorer(item.path) },
                      { type: "separator" as const },
                    ]
                  : []),
                {
                  type: "item",
                  label: "Rename (F2)",
                  onSelect: () => beginPinRename(item),
                },
                ...(runningInWindowsApp()
                  ? [
                      {
                        type: "item" as const,
                        label: "Delete",
                        danger: true,
                        onSelect: () =>
                          void useCanopy.getState().recycleDiskPaths([item.path]).then((ok) => {
                            if (ok) useCanopy.getState().removeItem(place.id, item.id);
                          }),
                      },
                    ]
                  : []),
                { type: "item", label: "Unpin", onSelect: () => useCanopy.getState().removeItem(place.id, item.id) },
                ...(runningInWindowsApp()
                  ? [
                      { type: "separator" as const },
                      {
                        type: "item" as const,
                        label: "Properties",
                        onSelect: () =>
                          void showFileProperties(item.path).catch((err: unknown) => {
                            useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open Properties." });
                          }),
                      },
                    ]
                  : []),
              ] as ContextMenuItem[];
            }
            const node = nodeById(nodes, item.nodeId);
            return [
              { type: "label", text: node?.name ?? "Pinned file" },
              ...(node
                ? [
                    { type: "item" as const, label: "Inspect / Rename", onSelect: () => useCanopy.getState().select(node.id) },
                    {
                      type: "item" as const,
                      label: "Copy path",
                      onSelect: () => {
                        void navigator.clipboard?.writeText(pathOf(nodes, node.id));
                        useCanopy.setState({ status: "Path copied." });
                      },
                    },
                  ]
                : []),
              { type: "separator" },
              { type: "item", label: "Unpin", danger: true, onSelect: () => useCanopy.getState().removeItem(place.id, item.id) },
            ] as ContextMenuItem[];
          })()}
        />
      )}
      {bgMenu && (
        <ContextMenu
          x={bgMenu.x}
          y={bgMenu.y}
          onClose={() => setBgMenu(null)}
          items={[
            { type: "item", label: "Add note", onSelect: () => useCanopy.getState().addNote(place.id) },
            { type: "separator" },
            {
              type: "item",
              label: place.view === "icons" ? "Show as list" : "Show as icons",
              onSelect: () => useCanopy.getState().updatePlace(place.id, { view: place.view === "icons" ? "list" : "icons" }),
            },
            { type: "separator" },
            { type: "label", text: "Sort by" },
            ...(
              [
                ["name", "Name"],
                ["type", "Item type"],
                ["size", "Size"],
                ["modified", "Date modified"],
                ["custom", "Custom order"],
              ] as Array<[SortKey, string]>
            ).map(([key, label]) => ({
              type: "item" as const,
              label: place.sort === key && key !== "custom" ? `${label} (${sortArrow(effDir)})` : label,
              checked: place.sort === key,
              onSelect: () => useCanopy.getState().setPlaceSort(place.id, key),
            })),
            ...(place.sort !== "custom"
              ? [
                  { type: "item" as const, label: "Ascending", checked: effDir === "asc", onSelect: () => useCanopy.getState().setPlaceSort(place.id, place.sort, "asc") },
                  { type: "item" as const, label: "Descending", checked: effDir === "desc", onSelect: () => useCanopy.getState().setPlaceSort(place.id, place.sort, "desc") },
                ]
              : []),
            { type: "separator" },
            { type: "label", text: "Icon size" },
            { type: "item", label: "Large icons", checked: iconSize === "large", onSelect: () => useCanopy.getState().setIconSize("large") },
            { type: "item", label: "Medium icons", checked: iconSize === "medium", onSelect: () => useCanopy.getState().setIconSize("medium") },
            { type: "item", label: "Small icons", checked: iconSize === "small", onSelect: () => useCanopy.getState().setIconSize("small") },
          ]}
        />
      )}
    </div>
  );
}
