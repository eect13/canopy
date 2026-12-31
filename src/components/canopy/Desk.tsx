import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Eye, Search } from "lucide-react";
import { snap } from "@/lib/canopy/layout";
import { isRecycleBinTarget } from "@/lib/canopy/recycleBin";
import { effectiveSortDir, sortArrow } from "@/lib/canopy/sort";
import { DEFAULT_SEARCH_AT, useCanopy } from "@/lib/canopy/store";
import type { SortKey, WindowsWallpaperInfo } from "@/lib/canopy/types";
import { emptyRecycleBin, getWindowsFolders, openMainWindow, openRecycleBin, openWindowsShellAction, readFolder, runningInWindowsApp, showShellContextMenu } from "@/lib/canopy/windows";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { PlaceFrame } from "./PlaceFrame";
import { RecycleBinTile } from "./RecycleBinTile";

export type LassoRect = { x: number; y: number; w: number; h: number };

export function Desk({
  showPages,
  scale = 1,
  liveDesktop = false,
  displayIdOverride,
  liveWallpaper = null,
  previewWallpaper = null,
  onRefreshWallpaper,
}: {
  showPages: boolean;
  scale?: number;
  liveDesktop?: boolean;
  displayIdOverride?: string;
  liveWallpaper?: WindowsWallpaperInfo | null;
  previewWallpaper?: WindowsWallpaperInfo | null;
  onRefreshWallpaper?: () => void;
}) {
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const page = pages.find((item) => item.id === pageId) ?? pages[0];
  const targetDisplayId = useCanopy((state) => displayIdOverride ?? state.displayId);
  const display = useCanopy((state) => {
    const match = state.displays.find((item) => item.id === targetDisplayId);
    if (match) return match;
    return liveDesktop && displayIdOverride ? null : state.displays[0] ?? null;
  });
  const displayCount = useCanopy((state) => state.displays.length);
  const wallpaper = useCanopy((state) => state.wallpaper);
  const hidden = useCanopy((state) => state.hiddenDisplayIds.includes(targetDisplayId));
  const isWindows = runningInWindowsApp();
  const peekMode = useCanopy((state) => state.peekMode);
  const snapOn = useCanopy((state) => state.snap);
  const lockLayout = useCanopy((state) => state.lockLayout);
  const alignGuides = useCanopy((state) => state.alignGuides);
  const highlightedPlaceId = useCanopy((state) => state.highlightedPlaceId);
  const searchWidget = useCanopy((state) => state.searchWidget);
  const searchAt = useCanopy((state) => state.searchAt);
  const iconSize = useCanopy((state) => state.iconSize);
  const showRecycleBin = useCanopy((state) => state.showRecycleBin);
  const profiles = useCanopy((state) => state.profiles);
  const activeProfileId = useCanopy((state) => state.activeProfileId);
  const query = useCanopy((state) => state.query);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; canvasX: number; canvasY: number; drawn?: LassoRect } | null>(null);
  const [lasso, setLasso] = useState<LassoRect | null>(null);
  const [hiddenPillShown, setHiddenPillShown] = useState(false);
  const suppressContextMenuRef = useRef(false);
  const surfaceRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!highlightedPlaceId) return;
    const node = document.querySelector(`[data-place-id="${highlightedPlaceId}"]`);
    node?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  }, [highlightedPlaceId]);

  useEffect(() => {
    if (!hidden) {
      setHiddenPillShown(false);
      return;
    }
    setHiddenPillShown(true);
    if (!liveDesktop) return;
    const timer = window.setTimeout(() => {
      setHiddenPillShown(false);
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [hidden, liveDesktop]);

  if (!page || !display) return null;
  const places = page.places.filter((place) => place.displayId === display.id);
  const visiblePlaces = hidden ? places.filter((place) => place.excludeFromQuickHide === true) : places;
  const bottom = Math.max(display.height, ...places.map((place) => place.y + (place.collapsed ? 44 : place.h) + 32));
  const right = Math.max(display.width, ...places.map((place) => place.x + place.w + 32));

  function toCanvas(clientX: number, clientY: number): { x: number; y: number } {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect) return { x: 16, y: 16 };
    return {
      x: Math.max(0, (clientX - rect.left) / scale),
      y: Math.max(0, (clientY - rect.top) / scale),
    };
  }

  function onDeskDoubleClick(event: { target: EventTarget; currentTarget: EventTarget }) {
    const target = event.target as HTMLElement;
    if (target.closest("section, button, input, select, textarea, form")) return;
    if (!useCanopy.getState().doubleClickHide) return;
    useCanopy.getState().toggleHidden(targetDisplayId);
  }

  function onDeskPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 2 || lockLayout) return;
    const target = event.target as HTMLElement;
    if (target.closest("section, button, input, select, textarea, form")) return;
    const start = toCanvas(event.clientX, event.clientY);
    const startClientX = event.clientX;
    const startClientY = event.clientY;
    let dragged = false;
    let currentRect: LassoRect | null = null;

    const move = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY);
      if (dist < 12 && !dragged) return;
      dragged = true;
      const pt = toCanvas(ev.clientX, ev.clientY);
      currentRect = {
        x: Math.round(Math.min(start.x, pt.x)),
        y: Math.round(Math.min(start.y, pt.y)),
        w: Math.round(Math.abs(pt.x - start.x)),
        h: Math.round(Math.abs(pt.y - start.y)),
      };
      setLasso(currentRect);
    };

    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setLasso(null);
      if (!dragged || !currentRect) return;
      suppressContextMenuRef.current = true;
      window.setTimeout(() => {
        suppressContextMenuRef.current = false;
      }, 250);
      const drawn: LassoRect = {
        x: currentRect.x,
        y: currentRect.y,
        w: Math.max(240, currentRect.w),
        h: Math.max(160, currentRect.h),
      };
      setCtxMenu({
        x: ev.clientX,
        y: ev.clientY,
        canvasX: drawn.x,
        canvasY: drawn.y,
        drawn,
      });
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function onDeskContextMenu(event: ReactMouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.closest("section, input, textarea, select, form")) return;
    event.preventDefault();
    event.stopPropagation();
    if (suppressContextMenuRef.current) return;
    const pt = toCanvas(event.clientX, event.clientY);
    const fx = event.clientX;
    const fy = event.clientY;
    const at = { x: Math.max(16, pt.x), y: Math.max(16, pt.y) };
    const sharedSort: SortKey | null =
      places.length > 0 && places.every((p) => p.sort === places[0].sort) ? places[0].sort : null;
    const sharedDir =
      sharedSort && sharedSort !== "custom" && places.every((p) => effectiveSortDir(p.sort, p.sortDir) === effectiveSortDir(places[0].sort, places[0].sortDir))
        ? effectiveSortDir(places[0].sort, places[0].sortDir)
        : null;
    if (liveDesktop && isWindows) {
      void showShellContextMenu({
        kind: "desktopBg",
        placement: "top",
        canopyItems: [
          {
            id: "view",
            label: "View",
            children: [
              { id: "view:large", label: "Large icons", checked: iconSize === "large" },
              { id: "view:medium", label: "Medium icons", checked: iconSize === "medium" },
              { id: "view:small", label: "Small icons", checked: iconSize === "small", separatorAfter: true },
              { id: "view:toggle-hide", label: "Show desktop fences", checked: !hidden },
              { id: "view:toggle-bin", label: "Show Recycle Bin", checked: showRecycleBin },
              { id: "view:toggle-snap", label: "Snap fences to grid", checked: snapOn },
            ],
          },
          {
            id: "sort",
            label: "Sort by",
            children: [
              { id: "sort:name", label: "Name", checked: sharedSort === "name" },
              { id: "sort:size", label: "Size", checked: sharedSort === "size" },
              { id: "sort:type", label: "Item type", checked: sharedSort === "type" },
              { id: "sort:modified", label: "Date modified", checked: sharedSort === "modified" },
              { id: "sort:custom", label: "Custom order", checked: sharedSort === "custom", separatorAfter: true },
              { id: "sort-dir:asc", label: "Ascending", checked: sharedDir === "asc" },
              { id: "sort-dir:desc", label: "Descending", checked: sharedDir === "desc" },
            ],
          },
          { id: "refresh", label: "Refresh", separatorAfter: true },
          ...(profiles.length > 0
            ? [
                {
                  id: "profiles",
                  label: "Profiles",
                  separatorAfter: true,
                  children: profiles.map((p) => ({
                    id: `profile:${p.id}`,
                    label: p.name,
                    checked: p.id === activeProfileId,
                  })),
                },
              ]
            : []),
          { id: "new-apps", label: "New App Fence here" },
          { id: "new-folder", label: "New Folder Fence here" },
          { id: "open-manager", label: "Open Canopy Manager", separatorAfter: true },
        ],
      }).then(
        (res) => {
          if (!res) {
            setCtxMenu({ x: fx, y: fy, canvasX: at.x, canvasY: at.y });
            return;
          }
          if (res.outcome === "canopy") {
            const store = useCanopy.getState();
            const id = res.canopyId ?? "";
            if (id === "view:large") store.setIconSize("large");
            else if (id === "view:medium") store.setIconSize("medium");
            else if (id === "view:small") store.setIconSize("small");
            else if (id === "view:toggle-hide") store.toggleHidden(targetDisplayId);
            else if (id === "view:toggle-bin") {
              store.setShowRecycleBin(!store.showRecycleBin);
            }
            else if (id === "view:toggle-snap") store.toggleSnap();
            else if (id.startsWith("sort:")) {
              const sortKey = id.slice(5) as SortKey;
              store.sortDisplayPlaces(targetDisplayId, sortKey);
            } else if (id === "sort-dir:asc" || id === "sort-dir:desc") {
              const dir = id === "sort-dir:asc" ? "asc" : "desc";
              store.sortDisplayPlaces(targetDisplayId, sharedSort && sharedSort !== "custom" ? sharedSort : "name", dir);
            } else if (id === "refresh") {
              store.bumpDisk();
              onRefreshWallpaper?.();
            } else if (id.startsWith("profile:")) {
              store.switchProfile(id.slice(8));
            } else if (id === "new-apps") store.addPlace("apps", at, targetDisplayId);
            else if (id === "new-folder") store.addPlace("portal", at, targetDisplayId);
            else if (id === "open-manager") void openMainWindow();
          } else if (res.outcome === "shell") {
            useCanopy.getState().bumpDisk();
          }
        },
        () => setCtxMenu({ x: fx, y: fy, canvasX: at.x, canvasY: at.y }),
      );
      return;
    }
    setCtxMenu({
      x: fx,
      y: fy,
      canvasX: at.x,
      canvasY: at.y,
    });
  }

  function dragSearch(event: ReactPointerEvent<HTMLFormElement>) {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("input")) return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const origin = useCanopy.getState().searchAt;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 4) return;
      moved = true;
      useCanopy.getState().setSearchAt(origin.x + (ev.clientX - startX) / scale, origin.y + (ev.clientY - startY) / scale, false);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!moved) return;
      const at = useCanopy.getState().searchAt;
      const store = useCanopy.getState();
      useCanopy.getState().setSearchAt(snap(at.x, store.snap, store.snapGridSize), snap(at.y, store.snap, store.snapGridSize), true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  const createAt = ctxMenu?.drawn
    ? { x: ctxMenu.drawn.x, y: ctxMenu.drawn.y, w: ctxMenu.drawn.w, h: ctxMenu.drawn.h }
    : ctxMenu
      ? { x: ctxMenu.canvasX, y: ctxMenu.canvasY }
      : undefined;

  async function createOnUserDesktop(kind: "dir" | "file") {
    const folders = await getWindowsFolders();
    const deskPath = folders?.desktop;
    if (!deskPath) return;
    const base = kind === "dir" ? "New Folder" : "New Text Document";
    const ext = kind === "dir" ? "" : ".txt";
    let name = `${base}${ext}`;
    try {
      const existing = await readFolder(deskPath);
      const lower = new Set(existing.map((e) => e.name.toLowerCase()));
      let n = 2;
      while (lower.has(name.toLowerCase()) && n < 200) {
        name = `${base} (${n})${ext}`;
        n += 1;
      }
    } catch {
      // Fall back to default name; Rust command guards collisions cleanly.
    }
    const store = useCanopy.getState();
    if (kind === "dir") await store.createDiskSubfolder(deskPath, name);
    else await store.createDiskFileEntry(deskPath, name);
  }

  const menuItems: ContextMenuItem[] = ctxMenu
    ? ctxMenu.drawn
      ? [
          { type: "label", text: `New fence (${ctxMenu.drawn.w}×${ctxMenu.drawn.h})` },
          {
            type: "item",
            label: "New App Fence here",
            onSelect: () => useCanopy.getState().addPlace("apps", createAt, targetDisplayId),
          },
          {
            type: "item",
            label: "New Folder Fence here",
            onSelect: () => useCanopy.getState().addPlace("portal", createAt, targetDisplayId),
          },
          {
            type: "item",
            label: "New Pinboard here",
            onSelect: () => useCanopy.getState().addPlace("shelf", createAt, targetDisplayId),
          },
        ]
      : liveDesktop && isWindows
        ? [
            {
              type: "item",
              label: "Refresh",
              onSelect: () => {
                useCanopy.getState().bumpDisk();
                void useCanopy.getState().syncLiveDesktopShortcuts();
                onRefreshWallpaper?.();
              },
            },
            { type: "separator" },
            {
              type: "item",
              label: "New Folder",
              onSelect: () => void createOnUserDesktop("dir"),
            },
            {
              type: "item",
              label: "New Text Document",
              onSelect: () => void createOnUserDesktop("file"),
            },
            { type: "separator" },
            { type: "item", label: "Open Desktop in Explorer", onSelect: () => void openWindowsShellAction("desktop-explorer") },
            { type: "item", label: "Open in Terminal", onSelect: () => void openWindowsShellAction("terminal") },
            { type: "item", label: "Open Recycle Bin", onSelect: () => void openRecycleBin() },
            {
              type: "item",
              label: "Empty Recycle Bin",
              onSelect: () =>
                void emptyRecycleBin().then(
                  (ok) => {
                    if (ok) {
                      useCanopy.getState().bumpDisk();
                      useCanopy.setState({ status: "Recycle Bin emptied." });
                    }
                  },
                  (err: unknown) => {
                    useCanopy.setState({ status: err instanceof Error ? err.message : "Could not empty Recycle Bin." });
                  },
                ),
            },
            { type: "item", label: "Display Settings", onSelect: () => void openWindowsShellAction("display") },
            { type: "item", label: "Personalize", onSelect: () => void openWindowsShellAction("personalize") },
            { type: "separator" },
            {
              type: "item",
              label: "New Fence here",
              onSelect: () => useCanopy.getState().addPlace("apps", createAt, targetDisplayId),
            },
            {
              type: "item",
              label: "Hide Fences",
              checked: hidden,
              onSelect: () => useCanopy.getState().toggleHidden(targetDisplayId),
            },
            {
              type: "item",
              label: "Open Canopy Manager",
              onSelect: () => void openMainWindow(),
            },
          ]
        : (() => {
            const sharedSort: SortKey | null =
              places.length > 0 && places.every((p) => p.sort === places[0].sort) ? places[0].sort : null;
            const sharedDir =
              sharedSort && sharedSort !== "custom" && places.every((p) => effectiveSortDir(p.sort, p.sortDir) === effectiveSortDir(places[0].sort, places[0].sortDir))
                ? effectiveSortDir(places[0].sort, places[0].sortDir)
                : null;
            return [
              {
                type: "item" as const,
                label: "New App Fence here",
                onSelect: () => useCanopy.getState().addPlace("apps", createAt, targetDisplayId),
              },
              {
                type: "item" as const,
                label: "New Folder Fence here",
                onSelect: () => useCanopy.getState().addPlace("portal", createAt, targetDisplayId),
              },
              {
                type: "item" as const,
                label: "New Pinboard here",
                onSelect: () => useCanopy.getState().addPlace("shelf", createAt, targetDisplayId),
              },
              { type: "separator" as const },
              { type: "label" as const, text: "Sort all fences by" },
              ...(
                [
                  ["name", "Name"],
                  ["size", "Size"],
                  ["type", "Item type"],
                  ["modified", "Date modified"],
                  ["custom", "Custom order"],
                ] as Array<[SortKey, string]>
              ).map(([key, label]) => ({
                type: "item" as const,
                label: sharedSort === key && key !== "custom" && sharedDir ? `${label} (${sortArrow(sharedDir)})` : label,
                checked: sharedSort === key,
                onSelect: () => useCanopy.getState().sortDisplayPlaces(targetDisplayId, key),
              })),
              ...(sharedSort && sharedSort !== "custom"
                ? [
                    {
                      type: "item" as const,
                      label: "Ascending",
                      checked: sharedDir === "asc",
                      onSelect: () => useCanopy.getState().sortDisplayPlaces(targetDisplayId, sharedSort, "asc"),
                    },
                    {
                      type: "item" as const,
                      label: "Descending",
                      checked: sharedDir === "desc",
                      onSelect: () => useCanopy.getState().sortDisplayPlaces(targetDisplayId, sharedSort, "desc"),
                    },
                  ]
                : []),
              { type: "separator" as const },
              {
                type: "item" as const,
                label: "Hide Fences",
                checked: hidden,
                onSelect: () => useCanopy.getState().toggleHidden(targetDisplayId),
              },
              { type: "item" as const, label: "Snap & Align", checked: snapOn, onSelect: () => useCanopy.getState().toggleSnap() },
              { type: "item" as const, label: "Lock fence positions", checked: lockLayout, onSelect: () => useCanopy.getState().toggleLockLayout() },
            ];
          })()
    : [];

  return (
    <div
      className={liveDesktop ? "relative h-dvh w-screen overflow-hidden bg-transparent" : "relative"}
      style={liveDesktop ? undefined : { width: right * scale, height: bottom * scale }}
    >
      <div
        ref={surfaceRef}
        className={liveDesktop ? "relative h-full w-full bg-transparent" : "relative"}
        style={
          liveDesktop
            ? undefined
            : {
                width: right,
                height: bottom,
                transform: scale === 1 ? undefined : `scale(${scale})`,
                transformOrigin: "top left",
              }
        }
        onDoubleClick={onDeskDoubleClick}
        onPointerDown={onDeskPointerDown}
        onContextMenu={onDeskContextMenu}
        onClick={(event) => {
          if (!liveDesktop || !peekMode) return;
          const target = event.target as HTMLElement;
          if (target.closest("section, button, input, select, textarea, form")) return;
          useCanopy.getState().setPeek(false);
        }}
      >
        {!liveDesktop && (
          <div
            className={
              "workspace-wallpaper absolute left-0 top-0 " +
              (previewWallpaper
                ? ""
                : wallpaper === "photo"
                  ? "workspace-wallpaper-photo"
                  : "workspace-wallpaper-plain")
            }
            style={{
              width: Math.max(display.width, right),
              height: Math.max(display.height, bottom),
              ...(previewWallpaper
                ? previewWallpaper.dataUrl
                  ? {
                      backgroundColor: previewWallpaper.backgroundColor,
                      backgroundImage: `url("${previewWallpaper.dataUrl}")`,
                      backgroundSize:
                        previewWallpaper.fit === "fit"
                          ? "contain"
                          : previewWallpaper.fit === "stretch"
                            ? "100% 100%"
                            : previewWallpaper.fit === "center" || previewWallpaper.fit === "tile"
                              ? "auto"
                              : "cover",
                      backgroundRepeat: previewWallpaper.fit === "tile" ? "repeat" : "no-repeat",
                      backgroundPosition: previewWallpaper.fit === "tile" ? "top left" : "center",
                    }
                  : { backgroundColor: previewWallpaper.backgroundColor }
                : {}),
            }}
          />
        )}
        <div className={liveDesktop ? "relative h-full w-full p-3" : "relative p-3"} style={liveDesktop ? undefined : { minHeight: bottom, minWidth: right }}>
          {searchWidget && (
            <form
              className="absolute z-30 flex h-10 w-64 cursor-grab items-center gap-2 rounded-full border border-line bg-bg/90 px-2.5 shadow-xl backdrop-blur-md active:cursor-grabbing"
              style={
                searchAt.x === DEFAULT_SEARCH_AT.x && searchAt.y === DEFAULT_SEARCH_AT.y
                  ? { top: showPages ? 52 : 10, left: "50%", transform: "translateX(-50%)" }
                  : { top: searchAt.y, left: searchAt.x }
              }
              aria-label="Workspace search"
              onSubmit={(event) => event.preventDefault()}
              onDoubleClick={(event) => event.stopPropagation()}
              onPointerDown={dragSearch}
            >
              <span title="Drag to move" className="grid size-8 shrink-0 place-items-center">
                <Search className="size-4 text-muted" />
              </span>
              <input
                data-canopy-search="true"
                aria-label="Workspace search"
                value={query}
                placeholder="Search (Ctrl+F)"
                onChange={(event) => useCanopy.getState().setQuery(event.target.value)}
                className="h-11 min-w-0 flex-1 cursor-text bg-transparent text-sm outline-none"
              />
              <button
                type="button"
                aria-label={query ? "Clear search" : "Close search"}
                onClick={() => {
                  if (query) useCanopy.getState().setQuery("");
                  else useCanopy.getState().setSearchWidget(false);
                }}
                className="grid size-6 shrink-0 place-items-center rounded-full text-xs text-muted hover:bg-fg/10 hover:text-fg"
              >
                ×
              </button>
            </form>
          )}
          {showPages && pages.length > 1 && (
            <nav className="absolute top-3 left-3 z-20 flex gap-1" aria-label="Pages">
              {pages.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={
                    item.id === page.id
                      ? "h-8 rounded-full bg-fg px-3 text-xs text-bg focus-visible:outline-2 focus-visible:outline-accent"
                      : "h-8 rounded-full bg-bg/70 px-3 text-xs backdrop-blur-md focus-visible:outline-2 focus-visible:outline-accent"
                  }
                  onClick={() => useCanopy.getState().setPage(item.id)}
                >
                  {item.name}
                </button>
              ))}
            </nav>
          )}
          {hidden && (
            <div
              aria-hidden={liveDesktop && !hiddenPillShown}
              className={
                (liveDesktop
                  ? "bottom-4 " + (hiddenPillShown ? "opacity-90 translate-y-0 " : "pointer-events-none opacity-0 translate-y-1 ")
                  : "top-4 opacity-100 ") +
                "absolute left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-line bg-bg/85 px-4 py-1.5 text-xs shadow-lg backdrop-blur-md transition-all duration-500"
              }
            >
              <Eye className="size-3.5 text-accent" />
              <span>
                {liveDesktop ? "Fences hidden · double-click wallpaper to show" : "Quick Hide active"}
                {visiblePlaces.length > 0 ? ` · ${visiblePlaces.length} pinned visible` : ""}
              </span>
              {!liveDesktop && (
                <button
                  type="button"
                  className="ml-1 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-medium text-accent-ink"
                  onClick={() => useCanopy.getState().toggleHidden(targetDisplayId)}
                >
                  Show all
                </button>
              )}
            </div>
          )}
          {!hidden && places.length === 0 && (
            <div className="relative z-10 max-w-sm rounded-xl border border-line/70 bg-bg/75 px-5 py-4 backdrop-blur-md">
              <p className="text-sm font-medium">This display has no fences yet.</p>
              <p className="mt-1 text-xs text-muted">Right-click and drag anywhere to draw a fence rectangle, or pick a quick starter below.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="h-9 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-ink" onClick={() => useCanopy.getState().addPlace("apps", undefined, targetDisplayId)}>
                  New App Fence
                </button>
                <button type="button" className="h-9 rounded-full border border-line bg-bg/80 px-3.5 text-xs" onClick={() => useCanopy.getState().addPlace("portal", undefined, targetDisplayId)}>
                  New Folder Fence
                </button>
              </div>
            </div>
          )}
          {visiblePlaces.map((place) => (
            <PlaceFrame
              key={place.id}
              place={place}
              scale={scale}
              cleanBoard={liveDesktop}
              liveWallpaper={liveWallpaper}
            />
          ))}

          {!hidden &&
            showRecycleBin &&
            (display.primary === true || displayCount === 1) &&
            !page.places.some((p) => p.kind === "apps" && (p.apps ?? []).some((a) => isRecycleBinTarget(a.target))) && (
              <RecycleBinTile display={display} scale={scale} liveDesktop={liveDesktop} />
            )}

          {alignGuides.map((g, i) =>
            g.axis === "x" ? (
              <div
                key={`gx-${i}`}
                aria-hidden="true"
                className="pointer-events-none absolute z-50 w-px bg-accent/90 shadow-[0_0_8px_rgba(163,230,53,0.7)]"
                style={{ left: g.pos, top: Math.max(0, g.start - 12), height: Math.max(24, g.end - g.start + 24) }}
              />
            ) : (
              <div
                key={`gy-${i}`}
                aria-hidden="true"
                className="pointer-events-none absolute z-50 h-px bg-accent/90 shadow-[0_0_8px_rgba(163,230,53,0.7)]"
                style={{ top: g.pos, left: Math.max(0, g.start - 12), width: Math.max(24, g.end - g.start + 24) }}
              />
            ),
          )}

          {lasso && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute z-50 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-accent/15 shadow-lg"
              style={{ left: lasso.x, top: lasso.y, width: lasso.w, height: lasso.h }}
            >
              <span className="rounded-full bg-bg/90 px-2.5 py-0.5 text-xs font-medium text-accent shadow">
                {Math.max(240, lasso.w)} × {Math.max(160, lasso.h)}
              </span>
            </div>
          )}
        </div>
      </div>

      {ctxMenu && <ContextMenu x={ctxMenu.x} y={ctxMenu.y} items={menuItems} onClose={() => setCtxMenu(null)} />}
    </div>
  );
}
