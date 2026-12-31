import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, Trash2 } from "lucide-react";
import { iconGridGapClass, iconGridStyle, iconLabelClass } from "@/lib/canopy/format";
import { isRecycleBinTarget, useRecycleBinInfo } from "@/lib/canopy/recycleBin";
import { moveGridSelection, toggleSelect } from "@/lib/canopy/selection";
import { effectiveSortDir, sortApps, sortArrow } from "@/lib/canopy/sort";
import { useEntryStats } from "@/lib/canopy/statCache";
import { useCanopy } from "@/lib/canopy/store";
import type { AppShortcut, Place, SortKey } from "@/lib/canopy/types";
import { emptyRecycleBin, launchApp, openMainWindow, openRecycleBin, revealInExplorer, runAsAdmin, runningInWindowsApp, showFileProperties, showShellContextMenu, type ShellMenuExtraItem } from "@/lib/canopy/windows";
import { AppIconTile } from "./AppIconTile";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { scrollFadeMaskStyle, useScrollOverflow } from "./useScrollOverflow";

export function AppsView({ place, onOpenPicker }: { place: Place; onOpenPicker: () => void }) {
  const apps = place.apps ?? [];
  const iconSize = useCanopy((state) => state.iconSize);
  const appearance = useCanopy((state) => state.appearance);
  const labelCls = iconLabelClass(appearance);
  const query = useCanopy((state) => state.query).trim().toLowerCase();
  const singleClickOpen = useCanopy((state) => state.singleClickOpen);
  const showRecycleBin = useCanopy((state) => state.showRecycleBin);
  const recycleBinSortPos = useCanopy((state) => state.recycleBinSortPos);
  const diskVersion = useCanopy((state) => state.diskVersion);
  const [overId, setOverId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; app: AppShortcut } | null>(null);
  const [bgMenu, setBgMenu] = useState<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const appsOverflow = useScrollOverflow(
    scrollRef,
    `${apps.length}:${iconSize}:${appearance.gridDensity}:${place.w}:${place.h}:${query}`,
  );
  const isWindows = runningInWindowsApp();
  const binInfo = useRecycleBinInfo();
  const getOtherAppFences = () => {
    const s = useCanopy.getState();
    const cur = s.pages.find((p) => p.id === s.pageId) ?? s.pages[0];
    return (cur?.places ?? []).filter((p) => p.kind === "apps" && p.id !== place.id);
  };
  const needsStats = place.sort === "size" || place.sort === "modified";
  const stats = useEntryStats(
    needsStats ? apps.map((a) => a.target) : [],
    needsStats,
    diskVersion,
  );
  const effDir = effectiveSortDir(place.sort, place.sortDir);

  const baseApps = showRecycleBin ? apps : apps.filter((a) => !isRecycleBinTarget(a.target));
  const filtered = query ? baseApps.filter((a) => `${a.name} ${a.target}`.toLowerCase().includes(query)) : baseApps;
  const shown = sortApps(filtered, place.sort, place.sortDir, recycleBinSortPos, stats);
  const tileSize = iconSize === "small" ? "small" : iconSize === "large" ? "large" : "medium";
  const binIconBox = tileSize === "small" ? "size-8" : tileSize === "large" ? "size-14" : "size-11";
  const binGlyphBox = tileSize === "small" ? "size-7" : tileSize === "large" ? "size-11" : "size-9";

  function openApp(app: AppShortcut) {
    if (isRecycleBinTarget(app.target)) {
      if (!isWindows) {
        useCanopy.setState({ status: "Recycle Bin opens inside the Windows app." });
        return;
      }
      void openRecycleBin().catch((err: unknown) => {
        useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open Recycle Bin." });
      });
      return;
    }
    void launchApp(app.target).then(
      () => useCanopy.setState({ status: `Launched ${app.name}.` }),
      (err: unknown) =>
        useCanopy.setState({
          status: err instanceof Error ? `${app.name}: ${err.message}` : `Could not launch ${app.name}.`,
        }),
    );
  }

  function isLocalTarget(target: string): boolean {
    const t = target.trim();
    return /^[a-zA-Z]:[\\/]/.test(t) || t.startsWith("\\\\");
  }

  function startDrag(event: ReactPointerEvent, appId: string) {
    if (event.button !== 0 || query) return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    dragged.current = false;

    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 6) return;
      dragged.current = true;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const hitApp = under?.closest("[data-app-id]")?.getAttribute("data-app-id") ?? null;
      const targetEl = under?.closest("[data-place-id]");
      const targetPlaceId = targetEl?.getAttribute("data-place-id");
      const targetKind = targetEl?.getAttribute("data-place-kind");
      setOverId(targetPlaceId === place.id ? hitApp : null);
      useCanopy
        .getState()
        .setDropTarget(targetPlaceId && targetPlaceId !== place.id && targetKind === "apps" ? targetPlaceId : null);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cleanup);
      setOverId(null);
      useCanopy.getState().setDropTarget(null);
    };

    const up = (ev: PointerEvent) => {
      cleanup();
      if (!dragged.current) return;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const hitApp = under?.closest("[data-app-id]")?.getAttribute("data-app-id");
      const targetEl = under?.closest("[data-place-id]");
      const targetPlaceId = targetEl?.getAttribute("data-place-id");
      const targetKind = targetEl?.getAttribute("data-place-kind");
      if (targetPlaceId && targetPlaceId !== place.id && targetKind === "apps") {
        useCanopy.getState().moveAppBetweenPlaces(place.id, appId, targetPlaceId);
        return;
      }
      if (!targetPlaceId) {
        const draggedApp = apps.find((a) => a.id === appId);
        if (draggedApp && isRecycleBinTarget(draggedApp.target)) {
          useCanopy.getState().restoreRecycleBinToDesktop(place.id);
          return;
        }
      }
      if (hitApp && hitApp !== appId && targetPlaceId === place.id) {
        useCanopy.getState().reorderAppsInPlace(place.id, appId, hitApp);
      }
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cleanup);
  }

  function getGridCols(): number {
    const el = gridRef.current;
    if (!el || typeof getComputedStyle !== "function") return 3;
    const tpl = getComputedStyle(el).gridTemplateColumns;
    if (!tpl || tpl === "none") return 1;
    return Math.max(1, tpl.trim().split(/\s+/).length);
  }

  function onGridKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;
    const orderedIds = shown.map((a) => a.id);
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      setSelectedIds(orderedIds);
      setAnchorId(orderedIds[0] ?? null);
      return;
    }
    if (
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight" ||
      event.key === "ArrowUp" ||
      event.key === "ArrowDown" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      event.preventDefault();
      const nextId = moveGridSelection(orderedIds, anchorId ?? selectedIds.at(-1) ?? null, event.key, getGridCols());
      if (nextId) {
        if (event.shiftKey && anchorId) {
          const res = toggleSelect(selectedIds, anchorId, nextId, orderedIds, { ctrl: false, shift: true });
          setSelectedIds(res.selected);
        } else {
          setSelectedIds([nextId]);
          setAnchorId(nextId);
        }
        gridRef.current?.querySelector<HTMLButtonElement>(`[data-app-id="${CSS.escape(nextId)}"] button`)?.focus();
      }
      return;
    }
    if (selectedIds.length === 0) return;
    if (event.key === "Enter" && selectedIds.length === 1) {
      const app = apps.find((a) => a.id === selectedIds[0]);
      if (app) {
        event.preventDefault();
        openApp(app);
      }
    } else if (event.key === "Delete") {
      event.preventDefault();
      useCanopy.getState().batchRemoveAppsFromPlace(place.id, selectedIds);
      setSelectedIds([]);
      setAnchorId(null);
    } else if (event.key === "Escape") {
      setSelectedIds([]);
      setAnchorId(null);
      if (useCanopy.getState().status.endsWith("selected")) {
        useCanopy.setState({ status: "" });
      }
    }
  }

  const bulkSelected = ctxMenu && selectedIds.length > 1 && selectedIds.includes(ctxMenu.app.id) ? selectedIds : null;

  const menuItems: ContextMenuItem[] = ctxMenu
    ? bulkSelected
      ? [
          { type: "label", text: `${bulkSelected.length} selected` },
          ...(() => {
            const otherAppFences = getOtherAppFences();
            return otherAppFences.length > 0
              ? [
                  ...otherAppFences.map((fence) => ({
                    type: "item" as const,
                    label: `Move ${bulkSelected.length} apps to ${fence.title}`,
                    onSelect: () => {
                      for (const id of bulkSelected) {
                        useCanopy.getState().moveAppBetweenPlaces(place.id, id, fence.id);
                      }
                      setSelectedIds([]);
                      setAnchorId(null);
                    },
                  })),
                  { type: "separator" as const },
                ]
              : [];
          })(),
          {
            type: "item",
            label: `Remove ${bulkSelected.length} apps from fence`,
            onSelect: () => {
              useCanopy.getState().batchRemoveAppsFromPlace(place.id, bulkSelected);
              setSelectedIds([]);
              setAnchorId(null);
            },
          },
          ...(isWindows
            ? [
                {
                  type: "item" as const,
                  label: `Delete ${bulkSelected.length} shortcuts`,
                  danger: true,
                  onSelect: () => {
                    const targets = apps
                      .filter((a) => bulkSelected.includes(a.id) && isLocalTarget(a.target))
                      .map((a) => a.target);
                    if (targets.length === 0) return;
                    void useCanopy
                      .getState()
                      .recycleDiskPaths(targets)
                      .then((ok) => {
                        if (ok) {
                          useCanopy.getState().batchRemoveAppsFromPlace(place.id, bulkSelected);
                          setSelectedIds([]);
                          setAnchorId(null);
                        }
                      });
                  },
                },
              ]
            : []),
        ]
      : isRecycleBinTarget(ctxMenu.app.target)
      ? [
          { type: "item", label: "Open Recycle Bin", onSelect: () => openApp(ctxMenu.app) },
          {
            type: "item",
            label: "Empty Recycle Bin",
            disabled: !isWindows || binInfo.items === 0,
            onSelect: () =>
              void emptyRecycleBin().then(
                (emptied) => {
                  if (emptied) {
                    useCanopy.getState().bumpDisk();
                    useCanopy.setState({ status: "Recycle Bin emptied." });
                  }
                },
                (err: unknown) => {
                  useCanopy.setState({ status: err instanceof Error ? err.message : "Could not empty Recycle Bin." });
                },
              ),
          },
          ...(() => {
            const otherAppFences = getOtherAppFences();
            return otherAppFences.length > 0
              ? [
                  { type: "separator" as const },
                  ...otherAppFences.map((fence) => ({
                    type: "item" as const,
                    label: `Move to ${fence.title}`,
                    onSelect: () => useCanopy.getState().moveAppBetweenPlaces(place.id, ctxMenu.app.id, fence.id),
                  })),
                ]
              : [];
          })(),
          { type: "separator" },
          {
            type: "item",
            label: "Put back on Desktop",
            onSelect: () => useCanopy.getState().restoreRecycleBinToDesktop(place.id),
          },
          {
            type: "item",
            label: "Remove from fence",
            onSelect: () => useCanopy.getState().removeAppFromPlace(place.id, ctxMenu.app.id),
          },
        ]
      : [
        { type: "item", label: "Open", onSelect: () => openApp(ctxMenu.app) },
        ...(isWindows && isLocalTarget(ctxMenu.app.target)
          ? [
              {
                type: "item" as const,
                label: "Run as Administrator",
                onSelect: () =>
                  void runAsAdmin(ctxMenu.app.target).catch((err: unknown) => {
                    useCanopy.setState({ status: err instanceof Error ? err.message : "Could not launch as Administrator." });
                  }),
              },
              {
                type: "item" as const,
                label: "Show in File Explorer",
                onSelect: () =>
                  void revealInExplorer(ctxMenu.app.target).catch((err: unknown) => {
                    useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open File Explorer." });
                  }),
              },
            ]
          : []),
        ...(() => {
          const otherAppFences = getOtherAppFences();
          return otherAppFences.length > 0
            ? [
                { type: "separator" as const },
                ...otherAppFences.map((fence) => ({
                  type: "item" as const,
                  label: `Move to ${fence.title}`,
                  onSelect: () => useCanopy.getState().moveAppBetweenPlaces(place.id, ctxMenu.app.id, fence.id),
                })),
              ]
            : [];
        })(),
        { type: "separator" },
        {
          type: "item",
          label: "Remove from fence",
          onSelect: () => useCanopy.getState().removeAppFromPlace(place.id, ctxMenu.app.id),
        },
        ...(isWindows && isLocalTarget(ctxMenu.app.target)
          ? [
              {
                type: "item" as const,
                label: "Delete shortcut",
                danger: true,
                onSelect: () =>
                  void useCanopy
                    .getState()
                    .recycleDiskPaths([ctxMenu.app.target])
                    .then((ok) => {
                      if (ok) {
                        useCanopy.getState().removeAppFromPlace(place.id, ctxMenu.app.id);
                        setSelectedIds([]);
                        setAnchorId(null);
                      }
                    }),
              },
              { type: "separator" as const },
              {
                type: "item" as const,
                label: "Properties",
                onSelect: () =>
                  void showFileProperties(ctxMenu.app.target).catch((err: unknown) => {
                    useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open Properties." });
                  }),
              },
            ]
          : []),
      ]
    : [];

  return (
    <div
      ref={scrollRef}
      tabIndex={-1}
      onKeyDown={onGridKeyDown}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          setSelectedIds([]);
          setAnchorId(null);
        }
      }}
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest("[data-app-id]")) return;
        event.preventDefault();
        event.stopPropagation();
        setCtxMenu(null);
        setBgMenu({ x: event.clientX, y: event.clientY });
      }}
      className="canopy-scroll canopy-scroll-gutter min-h-0 flex-1 overflow-y-auto overflow-x-hidden pl-2 pr-2.5 pt-1.5 pb-6 outline-none"
      style={scrollFadeMaskStyle(appsOverflow.top, appsOverflow.bottom)}
    >
      {shown.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-2 py-3 text-xs text-muted">
          <p>{apps.length === 0 ? "Empty fence — right-click to add apps." : "Nothing matches."}</p>
          {apps.length === 0 && (
            <button
              type="button"
              onClick={onOpenPicker}
              className="rounded-md border border-line bg-bg/50 px-2.5 py-1 text-xs text-fg hover:bg-fg/10"
            >
              Add apps…
            </button>
          )}
        </div>
      ) : (
        <div
          ref={gridRef}
          className={`grid content-start ${iconGridGapClass(appearance.gridDensity)}`}
          style={iconGridStyle(iconSize, appearance.gridDensity)}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedIds([]);
              setAnchorId(null);
            }
          }}
        >
          {shown.map((app) => {
            const selected = selectedIds.includes(app.id);
            const isBin = isRecycleBinTarget(app.target);
            return (
              <div
                key={app.id}
                data-app-id={app.id}
                data-recycle-bin={isBin ? "true" : undefined}
                className={"rounded-lg transition-colors " + (overId === app.id ? "bg-accent/20 ring-1 ring-accent" : "")}
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  onPointerDown={(event) => startDrag(event, app.id)}
                  onClick={(event) => {
                    if (dragged.current) return;
                    event.stopPropagation();
                    const hasMod = event.ctrlKey || event.metaKey || event.shiftKey;
                    const res = toggleSelect(selectedIds, anchorId, app.id, shown.map((a) => a.id), {
                      ctrl: event.ctrlKey || event.metaKey,
                      shift: event.shiftKey,
                    });
                    setSelectedIds(res.selected);
                    setAnchorId(res.anchor);
                    useCanopy.setState({
                      status:
                        res.selected.length > 1
                          ? `${res.selected.length} apps selected`
                          : isBin
                            ? binInfo.items > 0
                              ? `Recycle Bin (${binInfo.items} ${binInfo.items === 1 ? "item" : "items"})`
                              : "Recycle Bin (Empty)"
                            : app.target || app.name,
                    });
                    if (singleClickOpen && !hasMod) openApp(app);
                  }}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    if (!singleClickOpen) openApp(app);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setBgMenu(null);
                    const multiActive = selectedIds.length > 1 && selectedIds.includes(app.id);
                    if (!multiActive) {
                      setSelectedIds([app.id]);
                      setAnchorId(app.id);
                    }
                    if (!multiActive && !isBin && isWindows && isLocalTarget(app.target)) {
                      const fx = event.clientX;
                      const fy = event.clientY;
                      const otherAppFences = getOtherAppFences();
                      const canopyItems: ShellMenuExtraItem[] = [
                        { id: "copy-path", label: "Copy as path", separatorAfter: otherAppFences.length > 0 },
                        ...otherAppFences.map((fence, idx) => ({
                          id: `move:${fence.id}`,
                          label: `Move to ${fence.title}`,
                          separatorAfter: idx === otherAppFences.length - 1,
                        })),
                        { id: "remove", label: "Remove from fence" },
                      ];
                      void showShellContextMenu({
                        kind: "item",
                        path: app.target,
                        placement: otherAppFences.length > 2 ? "submenu" : "bottom",
                        canopyItems,
                      }).then(
                        (res) => {
                          if (!res) {
                            setCtxMenu({ x: fx, y: fy, app });
                            return;
                          }
                          if (res.outcome === "canopy" && res.canopyId) {
                            if (res.canopyId === "copy-path") {
                              void navigator.clipboard?.writeText(`"${app.target}"`);
                              useCanopy.setState({ status: "Copied path to clipboard." });
                            } else if (res.canopyId === "remove") {
                              useCanopy.getState().removeAppFromPlace(place.id, app.id);
                            } else if (res.canopyId.startsWith("move:")) {
                              const destId = res.canopyId.slice(5);
                              useCanopy.getState().moveAppBetweenPlaces(place.id, app.id, destId);
                            }
                          } else if (res.outcome === "shell") {
                            useCanopy.getState().bumpDisk();
                            window.setTimeout(() => void useCanopy.getState().syncLiveDesktopShortcuts(), 600);
                          }
                        },
                        () => setCtxMenu({ x: fx, y: fy, app }),
                      );
                      return;
                    }
                    setCtxMenu({ x: event.clientX, y: event.clientY, app });
                  }}
                  title={
                    isBin
                      ? binInfo.items > 0
                        ? `Recycle Bin (${binInfo.items} ${binInfo.items === 1 ? "item" : "items"})`
                        : "Recycle Bin (Empty)"
                      : app.name
                  }
                  className={
                    "group relative flex w-full flex-col items-center gap-1.5 rounded-lg px-1 py-2 text-center hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent " +
                    (singleClickOpen ? "cursor-pointer " : "") +
                    (selected ? "bg-accent/20 ring-1 ring-accent/55" : "")
                  }
                >
                  {isBin ? (
                    <>
                      {binInfo.icon ? (
                        <img src={binInfo.icon} alt="" draggable={false} className={`${binIconBox} shrink-0 object-contain select-none`} />
                      ) : (
                        <span className={`grid ${binIconBox} shrink-0 place-items-center text-fg/80 drop-shadow`}>
                          <Trash2 className={binGlyphBox} strokeWidth={1.5} />
                        </span>
                      )}
                      {binInfo.items > 0 && (
                        <span className="absolute top-1.5 right-1.5 rounded-full bg-bg/85 px-1.5 py-0.5 text-[10px] leading-none text-accent shadow">
                          {binInfo.items}
                        </span>
                      )}
                    </>
                  ) : (
                    <AppIconTile glyph={app.glyph} color={app.color} target={app.target} size={tileSize} />
                  )}
                  <span className={labelCls}>
                    {isBin ? "Recycle Bin" : app.name}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {appsOverflow.bottom && (
        <div className="pointer-events-none absolute inset-x-0 bottom-1 z-20 flex justify-center" aria-hidden="true">
          <span className="grid size-4 place-items-center rounded-full border border-white/12 bg-bg/75 text-fg/70 shadow-sm">
            <ChevronDown className="size-3" />
          </span>
        </div>
      )}

      {selectedIds.length > 1 && (
        <div className="pointer-events-auto sticky bottom-1 mx-auto mt-1.5 flex w-fit items-center gap-2 rounded-full border border-line bg-bg/92 px-3 py-1 text-[11px] text-fg shadow-lg backdrop-blur-md">
          <span className="font-medium text-accent">{selectedIds.length} selected</span>
          <span className="text-muted">· Del to remove · Esc</span>
        </div>
      )}

      {bgMenu && (
        <ContextMenu
          x={bgMenu.x}
          y={bgMenu.y}
          onClose={() => setBgMenu(null)}
          items={[
            { type: "label", text: "View" },
            { type: "item", label: "Large icons", checked: iconSize === "large", onSelect: () => useCanopy.getState().setIconSize("large") },
            { type: "item", label: "Medium icons", checked: iconSize === "medium", onSelect: () => useCanopy.getState().setIconSize("medium") },
            { type: "item", label: "Small icons", checked: iconSize === "small", onSelect: () => useCanopy.getState().setIconSize("small") },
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
                  { type: "separator" as const },
                  {
                    type: "item" as const,
                    label: "Ascending",
                    checked: effDir === "asc",
                    onSelect: () => useCanopy.getState().setPlaceSort(place.id, place.sort, "asc"),
                  },
                  {
                    type: "item" as const,
                    label: "Descending",
                    checked: effDir === "desc",
                    onSelect: () => useCanopy.getState().setPlaceSort(place.id, place.sort, "desc"),
                  },
                ]
              : []),
            { type: "separator" },
            { type: "item", label: "Add apps…", onSelect: onOpenPicker },
            {
              type: "item",
              label: "Refresh",
              onSelect: () => {
                useCanopy.getState().bumpDisk();
              },
            },
            ...(isWindows
              ? [
                  { type: "separator" as const },
                  { type: "item" as const, label: "Open Canopy Manager", onSelect: () => void openMainWindow() },
                ]
              : []),
          ]}
        />
      )}

      {ctxMenu && <ContextMenu x={ctxMenu.x} y={ctxMenu.y} items={menuItems} onClose={() => setCtxMenu(null)} />}
    </div>
  );
}
