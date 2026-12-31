import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowUp, ChevronDown, ExternalLink, RefreshCw } from "lucide-react";
import { guessAppStyle } from "@/lib/canopy/appsCatalog";
import { getWindowsFolders, openPath, pickFolder, readFolder, revealInExplorer, runAsAdmin, runningInWindowsApp, showFileProperties, showShellContextMenu, type DiskEntry, type ShellMenuExtraItem } from "@/lib/canopy/windows";
import { insertId } from "@/lib/canopy/layout";
import { isDiskPath, joinDisk, parentDiskPath } from "@/lib/canopy/paths";
import { moveGridSelection, toggleSelect } from "@/lib/canopy/selection";
import type { Place, SortKey } from "@/lib/canopy/types";
import { effectiveSortDir, sortArrow, sortDiskEntries } from "@/lib/canopy/sort";
import { useCanopy } from "@/lib/canopy/store";
import { iconClass, iconGridGapClass, iconGridStyle, iconLabelClass } from "@/lib/canopy/format";
import { listDir, nodeById, pathOf, pathSegments } from "@/lib/canopy/vfs";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { FileIcon } from "./FileIcon";
import { scrollFadeMaskStyle, useScrollOverflow } from "./useScrollOverflow";

function DiskPortal({ place }: { place: Place }) {
  const [entries, setEntries] = useState<DiskEntry[] | null>(null);
  const [error, setError] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [anchorPath, setAnchorPath] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ path: string; name: string; kind: "file" | "dir" } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [creating, setCreating] = useState<"dir" | "file" | null>(null);
  const [createDraft, setCreateDraft] = useState("");
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; entry: DiskEntry; fullPath: string } | null>(null);
  const [bgMenu, setBgMenu] = useState<{ x: number; y: number } | null>(null);
  const [dropSubdir, setDropSubdir] = useState<string | null>(null);
  const [overDiskName, setOverDiskName] = useState<string | null>(null);
  const [navStack, setNavStack] = useState<string[]>([]);
  const diskVersion = useCanopy((state) => state.diskVersion);
  const diskClipboard = useCanopy((state) => state.diskClipboard);
  const query = useCanopy((state) => state.query).trim().toLowerCase();
  const iconSize = useCanopy((state) => state.iconSize);
  const appearance = useCanopy((state) => state.appearance);
  const singleClickOpen = useCanopy((state) => state.singleClickOpen);
  const hideDesktopDuplicateShortcuts = useCanopy((state) => state.hideDesktopDuplicateShortcuts);
  const labelCls = iconLabelClass(appearance);
  const isDesktopPortal = place.location.toLowerCase().endsWith("\\desktop") || place.location.toLowerCase().endsWith("/desktop");
  const locationKey = `disk:${place.location.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()}`;
  const effDir = effectiveSortDir(place.sort, place.sortDir);
  const box = iconClass(iconSize);
  const parent = parentDiskPath(place.location);
  const dragged = useRef(false);
  const diskGridRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const createInputRef = useRef<HTMLInputElement>(null);
  const diskOverflow = useScrollOverflow(
    diskGridRef,
    `${entries?.length ?? -1}:${place.view}:${iconSize}:${appearance.gridDensity}:${place.w}:${place.h}:${query}`,
  );

  useEffect(() => {
    let cancel = false;
    let settled = false;
    setError("");
    const loadOnce = () =>
      readFolder(place.location).then(
        (rows) => {
          settled = true;
          if (!cancel) setEntries(rows);
        },
        (err: unknown) => {
          settled = true;
          if (!cancel) {
            setEntries(null);
            setError(err instanceof Error ? err.message : "Could not read that folder.");
          }
        },
      );
    void loadOnce();
    const retryTimer = window.setTimeout(() => {
      if (!cancel && !settled) void loadOnce();
    }, 3500);
    const timeoutTimer = window.setTimeout(() => {
      if (!cancel && !settled) {
        settled = true;
        setEntries(null);
        setError("Folder took too long to load.");
      }
    }, 8000);
    return () => {
      cancel = true;
      window.clearTimeout(retryTimer);
      window.clearTimeout(timeoutTimer);
    };
  }, [place.location, diskVersion, refreshTick]);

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

  useEffect(() => {
    if (creating) createInputRef.current?.focus();
  }, [creating]);

  function beginRename(entry: DiskEntry, fullPath: string) {
    setCreating(null);
    setRenaming({ path: fullPath, name: entry.name, kind: entry.kind });
    setRenameDraft(entry.name);
  }

  function refreshSoon() {
    setRefreshTick((tick) => tick + 1);
    useCanopy.getState().bumpDisk();
    window.setTimeout(() => {
      setRefreshTick((tick) => tick + 1);
      useCanopy.getState().bumpDisk();
    }, 700);
  }

  function commitRename() {
    if (!renaming) return;
    const trimmed = renameDraft.trim();
    const targetPath = renaming.path;
    const origName = renaming.name;
    setRenaming(null);
    if (!trimmed || trimmed === origName) return;
    void useCanopy.getState().renameDiskItem(targetPath, trimmed);
  }

  function commitCreate() {
    if (!creating) return;
    const trimmed = createDraft.trim();
    const kind = creating;
    setCreating(null);
    setCreateDraft("");
    if (!trimmed) return;
    if (kind === "dir") void useCanopy.getState().createDiskSubfolder(place.location, trimmed);
    else void useCanopy.getState().createDiskFileEntry(place.location, trimmed);
  }

  function startDiskDrag(event: ReactPointerEvent, entry: DiskEntry, fullPath: string) {
    if (event.button !== 0 || query || renaming?.path === fullPath) return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    dragged.current = false;
    let activeRecycleEl: Element | null = null;
    const setRecycleHighlight = (el: Element | null) => {
      if (activeRecycleEl && activeRecycleEl !== el) activeRecycleEl.removeAttribute("data-drop-active");
      if (el) el.setAttribute("data-drop-active", "true");
      activeRecycleEl = el;
    };
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 6) return;
      dragged.current = true;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const recycleEl = under?.closest("[data-recycle-bin]") ?? null;
      if (recycleEl) {
        setRecycleHighlight(recycleEl);
        setDropSubdir(null);
        useCanopy.getState().setDropTarget(null);
        return;
      }
      setRecycleHighlight(null);
      const subDir = under?.closest("[data-disk-dir]")?.getAttribute("data-disk-dir") ?? null;
      if (subDir && subDir !== fullPath) {
        setDropSubdir(subDir);
        setOverDiskName(null);
        useCanopy.getState().setDropTarget(null);
      } else {
        setDropSubdir(null);
        const targetPlaceEl = under?.closest("[data-place-id]");
        const placeId = targetPlaceEl?.getAttribute("data-place-id");
        const hitName = placeId === place.id ? under?.closest("[data-disk-name]")?.getAttribute("data-disk-name") ?? null : null;
        setOverDiskName(hitName && hitName !== entry.name ? hitName : null);
        useCanopy.getState().setDropTarget(placeId && placeId !== place.id ? placeId : null);
      }
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cleanup);
      setRecycleHighlight(null);
      setDropSubdir(null);
      setOverDiskName(null);
      useCanopy.getState().setDropTarget(null);
    };
    const up = (ev: PointerEvent) => {
      cleanup();
      if (!dragged.current) return;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const store = useCanopy.getState();
      if (under?.closest("[data-recycle-bin]")) {
        void store.recycleDiskPaths([fullPath]);
        return;
      }
      const subDir = under?.closest("[data-disk-dir]")?.getAttribute("data-disk-dir");
      if (subDir && subDir !== fullPath) {
        void store.moveDiskEntryToFolder(fullPath, subDir);
        return;
      }
      const targetId = under?.closest("[data-place-id]")?.getAttribute("data-place-id");
      if (targetId === place.id) {
        const hitName = under?.closest("[data-disk-name]")?.getAttribute("data-disk-name");
        if (hitName && hitName !== entry.name && entries) {
          const ordered = sortDiskEntries(entries, place.sort, place.sortDir, place.order?.[locationKey]).map((e) => e.name);
          const nextOrder = insertId(ordered, entry.name, hitName);
          store.reorderDiskEntriesInPlace(place.id, locationKey, nextOrder);
        }
        return;
      }
      if (!targetId) return;
      const targetPlace = store.pages.flatMap((p) => p.places).find((p) => p.id === targetId);
      if (!targetPlace) return;
      if (targetPlace.kind === "shelf") {
        store.pinDiskItem({ path: fullPath, name: entry.name, kind: entry.kind });
      } else if (targetPlace.kind === "apps" && entry.kind === "file") {
        const stem = entry.name.replace(/\.(exe|lnk|url|bat|cmd|appref-ms)$/i, "");
        const style = guessAppStyle(stem, fullPath);
        store.addAppToPlace(targetPlace.id, { name: stem, target: fullPath, glyph: style.glyph, color: style.color });
      } else if (isDiskPath(targetPlace.location)) {
        void store.moveDiskEntryToFolder(fullPath, targetPlace.location);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cleanup);
  }

  function getDiskGridCols(): number {
    if (place.view !== "icons") return 1;
    const el = diskGridRef.current;
    if (!el || typeof getComputedStyle !== "function") return 3;
    const tpl = getComputedStyle(el).gridTemplateColumns;
    if (!tpl || tpl === "none") return 1;
    return Math.max(1, tpl.trim().split(/\s+/).length);
  }

  function computeVisibleEntries(list: DiskEntry[]): DiskEntry[] {
    const hideTargets = (() => {
      if (!isDesktopPortal || !hideDesktopDuplicateShortcuts) return null;
      const s = useCanopy.getState();
      const cur = s.pages.find((p) => p.id === s.pageId) ?? s.pages[0];
      return new Set(
        (cur?.places ?? [])
          .filter((p) => p.kind === "apps")
          .flatMap((p) => (p.apps ?? []).map((a) => a.target.replace(/\\/g, "/").toLowerCase())),
      );
    })();
    return list.filter((entry) => {
      const lowerName = entry.name.toLowerCase();
      if (lowerName === "desktop.ini") return false;
      if (hideTargets && (lowerName.endsWith(".lnk") || lowerName.endsWith(".url"))) {
        const full = joinDisk(place.location, entry.name).replace(/\\/g, "/").toLowerCase();
        if (hideTargets.has(full)) return false;
      }
      return !query || lowerName.includes(query);
    });
  }

  function onPortalKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (renaming || creating) return;
    const target = event.target as HTMLElement;
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;
    const store = useCanopy.getState();
    const visiblePaths = entries
      ? sortDiskEntries(computeVisibleEntries(entries), place.sort, place.sortDir, place.order?.[locationKey]).map((e) =>
          joinDisk(place.location, e.name),
        )
      : [];
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      setSelectedPaths(visiblePaths);
      setAnchorPath(visiblePaths[0] ?? null);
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
      const nextPath = moveGridSelection(visiblePaths, anchorPath ?? selectedPaths.at(-1) ?? null, event.key, getDiskGridCols());
      if (nextPath) {
        if (event.shiftKey && anchorPath) {
          const res = toggleSelect(selectedPaths, anchorPath, nextPath, visiblePaths, { ctrl: false, shift: true });
          setSelectedPaths(res.selected);
        } else {
          setSelectedPaths([nextPath]);
          setAnchorPath(nextPath);
        }
      }
      return;
    }
    if (event.key === "Escape" && selectedPaths.length > 0) {
      setSelectedPaths([]);
      setAnchorPath(null);
      if (useCanopy.getState().status.endsWith("selected")) {
        useCanopy.setState({ status: "" });
      }
      return;
    }
    const primarySel = selectedPaths.at(-1) ?? null;
    if (event.key === "F2" && primarySel && entries) {
      const match = entries.find((e) => joinDisk(place.location, e.name) === primarySel);
      if (match) {
        event.preventDefault();
        beginRename(match, primarySel);
      }
    } else if (event.key === "Enter" && primarySel) {
      event.preventDefault();
      if (runningInWindowsApp()) {
        void openPath(primarySel).catch((err: unknown) => {
          useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open that item." });
        });
      } else if (entries) {
        const match = entries.find((e) => joinDisk(place.location, e.name) === primarySel);
        if (match?.kind === "dir") {
          setNavStack((cur) => [...cur, place.location]);
          useCanopy.getState().setLocation(place.id, primarySel);
        }
      }
    } else if (event.key === "Delete" && selectedPaths.length > 0) {
      event.preventDefault();
      void store.recycleDiskPaths(selectedPaths).then((ok) => {
        if (ok) {
          setSelectedPaths([]);
          setAnchorPath(null);
        }
      });
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && selectedPaths.length > 0) {
      event.preventDefault();
      store.setDiskClipboard({ mode: "copy", paths: [...selectedPaths] });
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "x" && selectedPaths.length > 0) {
      event.preventDefault();
      store.setDiskClipboard({ mode: "cut", paths: [...selectedPaths] });
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v" && store.diskClipboard?.paths.length) {
      event.preventDefault();
      void store.pasteDiskClipboard(place.location);
    }
  }

  if (error) {
    return (
      <div className="flex flex-col items-start gap-2.5 px-3 py-4 text-xs">
        <p className="text-muted">{error}</p>
        <p className="text-[11px] text-muted/80" title={place.location}>
          Path: <span className="break-all text-fg/80">{place.location}</span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              void pickFolder().then((picked) => {
                if (picked) useCanopy.getState().setLocation(place.id, picked);
              });
            }}
            className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:opacity-90"
          >
            Pick Folder…
          </button>
          <button
            type="button"
            onClick={() => setRefreshTick((tick) => tick + 1)}
            className="rounded-md border border-line bg-bg/60 px-2.5 py-1 text-[11px] text-fg hover:bg-fg/10"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => {
              void getWindowsFolders().then((f) => {
                if (!f) return;
                const title = place.title.toLowerCase();
                const target = title.includes("download")
                  ? f.downloads
                  : title.includes("desktop")
                    ? f.desktop
                    : f.documents;
                if (target) useCanopy.getState().setLocation(place.id, target);
              });
            }}
            className="rounded-md border border-line bg-bg/60 px-2.5 py-1 text-[11px] text-fg hover:bg-fg/10"
          >
            Reset to Windows Folder
          </button>
        </div>
      </div>
    );
  }
  if (!entries) return <p className="px-3 py-4 text-sm text-muted">Reading folder…</p>;
  const filteredEntries = computeVisibleEntries(entries);
  const shown = sortDiskEntries(filteredEntries, place.sort, place.sortDir, place.order?.[locationKey]);
  const cutSet = new Set(
    diskClipboard?.mode === "cut" ? diskClipboard.paths.map((p) => p.replace(/\\/g, "/").toLowerCase()) : [],
  );

  return (
    <div
      tabIndex={-1}
      onKeyDown={onPortalKeyDown}
      className="relative flex min-h-0 flex-1 flex-col outline-none"
    >
      {navStack.length > 0 && (
        <div className="flex h-7 shrink-0 items-center gap-1 border-t border-white/10 px-2">
          <button
            type="button"
            aria-label="Up one folder"
            title={parent ? `Back to ${navStack.at(-1) ?? parent}` : "Back"}
            className="grid size-6 shrink-0 place-items-center rounded-sm text-fg/80 hover:bg-fg/10 disabled:opacity-35"
            onClick={() => {
              const prev = navStack.at(-1);
              if (prev) {
                setNavStack((cur) => cur.slice(0, -1));
                useCanopy.getState().setLocation(place.id, prev);
              } else if (parent) {
                useCanopy.getState().setLocation(place.id, parent);
              }
            }}
          >
            <ArrowUp className="size-3.5" />
          </button>
          <p className="min-w-0 flex-1 truncate text-[11px] text-fg/75" title={place.location}>
            {place.location}
          </p>
          {runningInWindowsApp() && (
            <>
              <button
                type="button"
                aria-label="Reveal folder"
                title="Open in File Explorer"
                className="grid size-6 shrink-0 place-items-center rounded-sm text-fg/75 hover:bg-fg/10 hover:text-fg"
                onClick={() => {
                  void revealInExplorer(place.location).catch((err: unknown) => {
                    useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open File Explorer." });
                  });
                }}
              >
                <ExternalLink className="size-3" />
              </button>
              <button
                type="button"
                aria-label="Refresh folder"
                title="Refresh"
                className="grid size-6 shrink-0 place-items-center rounded-sm text-fg/75 hover:bg-fg/10 hover:text-fg"
                onClick={() => setRefreshTick((tick) => tick + 1)}
              >
                <RefreshCw className="size-3" />
              </button>
            </>
          )}
        </div>
      )}

      {creating && (
        <form
          className="flex shrink-0 items-center gap-1 border-b border-white/10 bg-bg/50 px-2 py-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            commitCreate();
          }}
        >
          <input
            ref={createInputRef}
            aria-label={creating === "dir" ? "New folder name" : "New file name"}
            value={createDraft}
            placeholder={creating === "dir" ? "New folder name" : "New file (e.g. notes.txt)"}
            onChange={(event) => setCreateDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setCreating(null);
                setCreateDraft("");
              }
            }}
            onBlur={commitCreate}
            className="h-7 min-w-0 flex-1 rounded-md border border-accent/60 bg-bg px-2 text-xs outline-none"
          />
        </form>
      )}

      <div
        ref={diskGridRef}
        className={
          place.view === "icons"
            ? `canopy-scroll canopy-scroll-gutter grid min-h-0 flex-1 content-start ${iconGridGapClass(appearance.gridDensity)} overflow-y-auto overflow-x-hidden pl-2 pr-2.5 pt-1.5 pb-6`
            : "canopy-scroll canopy-scroll-gutter min-h-0 flex-1 overflow-y-auto overflow-x-hidden pl-1.5 pr-2 pt-1 pb-6"
        }
        style={
          place.view === "icons"
            ? { ...iconGridStyle(iconSize, appearance.gridDensity), ...scrollFadeMaskStyle(diskOverflow.top, diskOverflow.bottom) }
            : scrollFadeMaskStyle(diskOverflow.top, diskOverflow.bottom)
        }
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            setSelectedPaths([]);
            setAnchorPath(null);
          }
        }}
        onContextMenu={(event) => {
          if ((event.target as HTMLElement).closest("[data-disk-item]")) return;
          event.preventDefault();
          event.stopPropagation();
          setCtxMenu(null);
          if (runningInWindowsApp()) {
            const fx = event.clientX;
            const fy = event.clientY;
            void showShellContextMenu({
              kind: "folderBg",
              path: place.location,
              placement: "top",
              canopyItems: [
                {
                  id: "view",
                  label: "View",
                  children: [
                    { id: "view:size:large", label: "Large icons", checked: iconSize === "large" },
                    { id: "view:size:medium", label: "Medium icons", checked: iconSize === "medium" },
                    { id: "view:size:small", label: "Small icons", checked: iconSize === "small", separatorAfter: true },
                    { id: "view:layout:icons", label: "Icons layout", checked: place.view === "icons" },
                    { id: "view:layout:list", label: "List layout", checked: place.view === "list" },
                  ],
                },
                {
                  id: "sort",
                  label: "Sort by",
                  children: [
                    { id: "sort:name", label: "Name", checked: place.sort === "name" },
                    { id: "sort:modified", label: "Date modified", checked: place.sort === "modified" },
                    { id: "sort:type", label: "Type", checked: place.sort === "type" },
                    { id: "sort:size", label: "Size", checked: place.sort === "size" },
                    { id: "sort:custom", label: "Custom order", checked: place.sort === "custom", separatorAfter: true },
                    { id: "sort-dir:asc", label: "Ascending", checked: place.sort !== "custom" && effDir === "asc" },
                    { id: "sort-dir:desc", label: "Descending", checked: place.sort !== "custom" && effDir === "desc" },
                  ],
                },
                { id: "refresh", label: "Refresh" },
              ],
            }).then(
              (res) => {
                if (!res) {
                  setBgMenu({ x: fx, y: fy });
                  return;
                }
                if (res.outcome === "canopy") {
                  const store = useCanopy.getState();
                  const id = res.canopyId ?? "";
                  if (id === "view:size:large") store.setIconSize("large");
                  else if (id === "view:size:medium") store.setIconSize("medium");
                  else if (id === "view:size:small") store.setIconSize("small");
                  else if (id === "view:layout:icons") store.updatePlace(place.id, { view: "icons" });
                  else if (id === "view:layout:list") store.updatePlace(place.id, { view: "list" });
                  else if (id.startsWith("sort:")) {
                    const sortKey = id.slice(5) as SortKey;
                    store.setPlaceSort(place.id, sortKey);
                  } else if (id === "sort-dir:asc" || id === "sort-dir:desc") {
                    const dir = id === "sort-dir:asc" ? "asc" : "desc";
                    store.setPlaceSort(place.id, place.sort === "custom" ? "name" : place.sort, dir);
                  } else if (id === "refresh") {
                    refreshSoon();
                  }
                } else if (res.outcome === "shell") {
                  refreshSoon();
                }
              },
              () => setBgMenu({ x: fx, y: fy }),
            );
            return;
          }
          setBgMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        {shown.length === 0 && (
          <p className="col-span-full px-2 py-2 text-sm text-muted">
            {entries.length === 0 ? "Empty folder. Right-click to create a folder or file." : "Nothing matches."}
          </p>
        )}
        {shown.map((entry) => {
          const fullPath = joinDisk(place.location, entry.name);
          const selected = selectedPaths.includes(fullPath);
          const isCut = cutSet.has(fullPath.replace(/\\/g, "/").toLowerCase());
          const isDirDrop = dropSubdir === fullPath;
          const isRenaming = renaming?.path === fullPath;
          const isReorderOver = overDiskName === entry.name;
          return (
            <div
              key={entry.name}
              data-disk-item="true"
              data-disk-name={entry.name}
              data-disk-dir={entry.kind === "dir" ? fullPath : undefined}
              className={isReorderOver ? "rounded-lg bg-accent/15 ring-1 ring-accent" : ""}
            >
              <button
                type="button"
                aria-pressed={selected}
                title={entry.name.replace(/\.(lnk|url)$/i, "")}
                className={
                  (place.view === "icons"
                    ? "flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-xs hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent"
                    : "flex h-10 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent") +
                  (selected ? " bg-accent/20 ring-1 ring-accent/50" : "") +
                  (isDirDrop ? " bg-accent/25 ring-2 ring-accent" : "") +
                  (isCut ? " opacity-50" : "")
                }
                onPointerDown={(event) => startDiskDrag(event, entry, fullPath)}
                onClick={(event) => {
                  if (dragged.current) return;
                  event.stopPropagation();
                  const hasMod = event.ctrlKey || event.metaKey || event.shiftKey;
                  const res = toggleSelect(
                    selectedPaths,
                    anchorPath,
                    fullPath,
                    shown.map((e) => joinDisk(place.location, e.name)),
                    { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey },
                  );
                  setSelectedPaths(res.selected);
                  setAnchorPath(res.anchor);
                  useCanopy.setState({ status: res.selected.length > 1 ? `${res.selected.length} items selected` : fullPath });
                  if (singleClickOpen && !hasMod) {
                    if (!runningInWindowsApp()) {
                      if (entry.kind === "dir") useCanopy.getState().setLocation(place.id, fullPath);
                      return;
                    }
                    void openPath(fullPath).catch((err: unknown) => {
                      useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open that item." });
                    });
                  }
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  if (singleClickOpen) return;
                  if (!runningInWindowsApp()) {
                    if (entry.kind === "dir") useCanopy.getState().setLocation(place.id, fullPath);
                    return;
                  }
                  void openPath(fullPath).catch((err: unknown) => {
                    useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open that item." });
                  });
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setBgMenu(null);
                  const multiActive = selectedPaths.length > 1 && selectedPaths.includes(fullPath);
                  if (!multiActive) {
                    setSelectedPaths([fullPath]);
                    setAnchorPath(fullPath);
                  }
                  if (!multiActive && runningInWindowsApp()) {
                    const fx = event.clientX;
                    const fy = event.clientY;
                    const canopyItems: ShellMenuExtraItem[] = [
                      ...(entry.kind === "dir" ? [{ id: "browse-inside", label: "Browse inside fence" }] : []),
                      { id: "copy-path", label: "Copy as path" },
                      { id: "pin", label: "Pin to Pinboard" },
                    ];
                    void showShellContextMenu({
                      kind: "item",
                      path: fullPath,
                      placement: "bottom",
                      canopyItems,
                    }).then(
                      (res) => {
                        if (!res) {
                          setCtxMenu({ x: fx, y: fy, entry, fullPath });
                          return;
                        }
                        if (res.outcome === "rename") {
                          beginRename(entry, fullPath);
                        } else if (res.outcome === "canopy") {
                          if (res.canopyId === "browse-inside") {
                            setNavStack((cur) => [...cur, place.location]);
                            useCanopy.getState().setLocation(place.id, fullPath);
                          } else if (res.canopyId === "copy-path") {
                            void navigator.clipboard?.writeText(`"${fullPath}"`);
                            useCanopy.setState({ status: "Copied path to clipboard." });
                          } else if (res.canopyId === "pin") {
                            useCanopy.getState().pinDiskItem({ path: fullPath, name: entry.name, kind: entry.kind });
                          }
                        } else if (res.outcome === "shell") {
                          refreshSoon();
                        }
                      },
                      () => setCtxMenu({ x: fx, y: fy, entry, fullPath }),
                    );
                    return;
                  }
                  setCtxMenu({ x: event.clientX, y: event.clientY, entry, fullPath });
                }}
              >
                <FileIcon kind={entry.kind} name={entry.name} box={box} diskPath={fullPath} />
                {isRenaming ? (
                  <input
                    ref={renameInputRef}
                    aria-label="Rename item"
                    value={renameDraft}
                    onClick={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                    onChange={(event) => setRenameDraft(event.target.value)}
                    onKeyDown={(event) => {
                      event.stopPropagation();
                      if (event.key === "Enter") commitRename();
                      else if (event.key === "Escape") setRenaming(null);
                    }}
                    onBlur={commitRename}
                    className="w-full min-w-0 rounded-sm border border-accent bg-bg px-1 py-0.5 text-center text-xs text-fg outline-none"
                  />
                ) : (
                  <span className={place.view === "icons" ? labelCls : "truncate"}>
                    {entry.name.replace(/\.(lnk|url)$/i, "")}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>

      {diskOverflow.bottom && (
        <div className="pointer-events-none absolute inset-x-0 bottom-1 z-20 flex justify-center" aria-hidden="true">
          <span className="grid size-4 place-items-center rounded-full border border-white/12 bg-bg/75 text-fg/70 shadow-sm">
            <ChevronDown className="size-3" />
          </span>
        </div>
      )}

      {selectedPaths.length > 1 && (
        <div className="pointer-events-auto sticky bottom-1 mx-auto my-1 flex w-fit items-center gap-2 rounded-full border border-line bg-bg/92 px-3 py-1 text-[11px] text-fg shadow-lg backdrop-blur-md">
          <span className="font-medium text-accent">{selectedPaths.length} selected</span>
          <span className="text-muted">· Del to recycle · Esc</span>
        </div>
      )}

      {bgMenu && (
        <ContextMenu
          x={bgMenu.x}
          y={bgMenu.y}
          onClose={() => setBgMenu(null)}
          items={[
            { type: "label", text: "Folder" },
            {
              type: "item",
              label: "New Folder",
              onSelect: () => {
                setCreateDraft("New Folder");
                setCreating("dir");
              },
            },
            {
              type: "item",
              label: "New Text File",
              onSelect: () => {
                setCreateDraft("New Document.txt");
                setCreating("file");
              },
            },
            ...(diskClipboard && diskClipboard.paths.length > 0
              ? [
                  {
                    type: "item" as const,
                    label: `Paste (${diskClipboard.paths.length})`,
                    onSelect: () => void useCanopy.getState().pasteDiskClipboard(place.location),
                  },
                ]
              : []),
            { type: "separator" },
            { type: "label", text: "Sort by" },
            ...(
              [
                ["name", "Name"],
                ["modified", "Date modified"],
                ["type", "Item type"],
                ["size", "Size"],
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
            ...(runningInWindowsApp()
              ? [
                  {
                    type: "item" as const,
                    label: "Open in File Explorer",
                    onSelect: () => void revealInExplorer(place.location),
                  },
                ]
              : []),
            { type: "item", label: "Refresh", onSelect: () => setRefreshTick((tick) => tick + 1) },
          ]}
        />
      )}

      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={
            selectedPaths.length > 1 && selectedPaths.includes(ctxMenu.fullPath)
              ? [
                  { type: "label", text: `${selectedPaths.length} selected` },
                  {
                    type: "item",
                    label: `Cut ${selectedPaths.length} items`,
                    onSelect: () => useCanopy.getState().setDiskClipboard({ mode: "cut", paths: [...selectedPaths] }),
                  },
                  {
                    type: "item",
                    label: `Copy ${selectedPaths.length} items`,
                    onSelect: () => useCanopy.getState().setDiskClipboard({ mode: "copy", paths: [...selectedPaths] }),
                  },
                  { type: "separator" },
                  {
                    type: "item",
                    label: `Send ${selectedPaths.length} items to Recycle Bin`,
                    danger: true,
                    onSelect: () =>
                      void useCanopy
                        .getState()
                        .recycleDiskPaths(selectedPaths)
                        .then((ok) => {
                          if (ok) {
                            setSelectedPaths([]);
                            setAnchorPath(null);
                          }
                        }),
                  },
                ]
              : ctxMenu.entry.kind === "dir"
              ? [
                  ...(runningInWindowsApp()
                    ? [
                        {
                          type: "item" as const,
                          label: "Open in File Explorer",
                          onSelect: () => void openPath(ctxMenu.fullPath),
                        },
                      ]
                    : []),
                  {
                    type: "item",
                    label: "Browse inside fence",
                    onSelect: () => {
                      setNavStack((cur) => [...cur, place.location]);
                      useCanopy.getState().setLocation(place.id, ctxMenu.fullPath);
                    },
                  },
                  { type: "separator" },
                  {
                    type: "item",
                    label: "Cut",
                    onSelect: () => useCanopy.getState().setDiskClipboard({ mode: "cut", paths: [ctxMenu.fullPath] }),
                  },
                  {
                    type: "item",
                    label: "Copy",
                    onSelect: () => useCanopy.getState().setDiskClipboard({ mode: "copy", paths: [ctxMenu.fullPath] }),
                  },
                  { type: "item", label: "Rename (F2)", onSelect: () => beginRename(ctxMenu.entry, ctxMenu.fullPath) },
                  {
                    type: "item",
                    label: "Delete",
                    danger: true,
                    onSelect: () => void useCanopy.getState().recycleDiskPaths([ctxMenu.fullPath]),
                  },
                  ...(runningInWindowsApp()
                    ? [
                        { type: "separator" as const },
                        {
                          type: "item" as const,
                          label: "Properties",
                          onSelect: () =>
                            void showFileProperties(ctxMenu.fullPath).catch((err: unknown) => {
                              useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open Properties." });
                            }),
                        },
                      ]
                    : []),
                ]
              : [
                  ...(runningInWindowsApp()
                    ? [
                        {
                          type: "item" as const,
                          label: "Open",
                          onSelect: () => void openPath(ctxMenu.fullPath),
                        },
                        ...(/\.(exe|lnk|bat|cmd|msi|ps1)$/i.test(ctxMenu.entry.name)
                          ? [
                              {
                                type: "item" as const,
                                label: "Run as Administrator",
                                onSelect: () =>
                                  void runAsAdmin(ctxMenu.fullPath).catch((err: unknown) => {
                                    useCanopy.setState({ status: err instanceof Error ? err.message : "Could not launch as Administrator." });
                                  }),
                              },
                            ]
                          : []),
                        {
                          type: "item" as const,
                          label: "Show in File Explorer",
                          onSelect: () => void revealInExplorer(ctxMenu.fullPath),
                        },
                      ]
                    : []),
                  { type: "separator" },
                  {
                    type: "item",
                    label: "Cut",
                    onSelect: () => useCanopy.getState().setDiskClipboard({ mode: "cut", paths: [ctxMenu.fullPath] }),
                  },
                  {
                    type: "item",
                    label: "Copy",
                    onSelect: () => useCanopy.getState().setDiskClipboard({ mode: "copy", paths: [ctxMenu.fullPath] }),
                  },
                  { type: "item", label: "Rename (F2)", onSelect: () => beginRename(ctxMenu.entry, ctxMenu.fullPath) },
                  {
                    type: "item",
                    label: "Delete",
                    danger: true,
                    onSelect: () => void useCanopy.getState().recycleDiskPaths([ctxMenu.fullPath]),
                  },
                  ...(runningInWindowsApp()
                    ? [
                        { type: "separator" as const },
                        {
                          type: "item" as const,
                          label: "Properties",
                          onSelect: () =>
                            void showFileProperties(ctxMenu.fullPath).catch((err: unknown) => {
                              useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open Properties." });
                            }),
                        },
                      ]
                    : []),
                ]
          }
        />
      )}
    </div>
  );
}

export function PortalView({ place }: { place: Place }) {
  if (isDiskPath(place.location)) return <DiskPortal place={place} />;
  return <VirtualPortal place={place} />;
}

function VirtualPortal({ place }: { place: Place }) {
  const nodes = useCanopy((state) => state.nodes);
  const root = place.rootId ? nodeById(nodes, place.rootId) : undefined;
  const cwd = (place.cwdId && nodeById(nodes, place.cwdId)) || root;
  const query = useCanopy((state) => state.query).trim().toLowerCase();
  const appearance = useCanopy((state) => state.appearance);
  const singleClickOpen = useCanopy((state) => state.singleClickOpen);
  const labelCls = iconLabelClass(appearance);
  const effDir = effectiveSortDir(place.sort, place.sortDir);
  const entries = cwd && cwd.kind === "dir" ? listDir(nodes, cwd.id, place.sort, place.order?.[cwd.id] ?? [], place.sortDir) : [];
  const shown = query ? entries.filter((entry) => entry.name.toLowerCase().includes(query)) : entries;
  const iconSize = useCanopy((state) => state.iconSize);
  const box = iconClass(iconSize);
  const [overId, setOverId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [bgMenu, setBgMenu] = useState<{ x: number; y: number } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; entryId: string; name: string; kind: "file" | "dir" } | null>(null);
  const dragged = useRef(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const virtualOverflow = useScrollOverflow(
    gridRef,
    `${shown.length}:${place.view}:${iconSize}:${appearance.gridDensity}:${place.w}:${place.h}:${query}`,
  );
  const segments = cwd ? pathSegments(nodes, cwd.id) : [];
  const rootIdx = root ? segments.findIndex((seg) => seg.id === root.id) : -1;
  const breadcrumbs = rootIdx >= 0 ? segments.slice(rootIdx) : segments;
  const parentSeg = breadcrumbs.length > 1 ? breadcrumbs[breadcrumbs.length - 2] : undefined;

  function getCols(): number {
    if (place.view !== "icons") return 1;
    const el = gridRef.current;
    if (!el || typeof getComputedStyle !== "function") return 3;
    const tpl = getComputedStyle(el).gridTemplateColumns;
    if (!tpl || tpl === "none") return 1;
    return Math.max(1, tpl.trim().split(/\s+/).length);
  }

  function onVirtualKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;
    const orderedIds = shown.map((e) => e.id);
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
      const nextId = moveGridSelection(orderedIds, anchorId ?? selectedIds.at(-1) ?? null, event.key, getCols());
      if (nextId) {
        if (event.shiftKey && anchorId) {
          const res = toggleSelect(selectedIds, anchorId, nextId, orderedIds, { ctrl: false, shift: true });
          setSelectedIds(res.selected);
        } else {
          setSelectedIds([nextId]);
          setAnchorId(nextId);
        }
      }
      return;
    }
    if (event.key === "Escape" && selectedIds.length > 0) {
      setSelectedIds([]);
      setAnchorId(null);
      if (useCanopy.getState().status.endsWith("selected")) {
        useCanopy.setState({ status: "" });
      }
      return;
    }
    if (event.key === "Enter" && selectedIds.length === 1) {
      const match = shown.find((e) => e.id === selectedIds[0]);
      if (match?.kind === "dir") {
        event.preventDefault();
        useCanopy.getState().setCwd(place.id, match.id);
        setSelectedIds([]);
        setAnchorId(null);
      }
    } else if (event.key === "Delete" && selectedIds.length > 0) {
      event.preventDefault();
      useCanopy.getState().batchRemoveVirtualNodes(selectedIds);
      setSelectedIds([]);
      setAnchorId(null);
    }
  }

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
    const cancel = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      setOverId(null);
      useCanopy.getState().setDropTarget(null);
    };
    const up = (ev: PointerEvent) => {
      cancel();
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
    window.addEventListener("pointercancel", cancel);
  }

  if (!root || root.kind !== "dir") {
    return <p className="px-3 py-4 text-sm text-muted">This panel is not pointed at a folder.</p>;
  }

  return (
    <div tabIndex={-1} onKeyDown={onVirtualKeyDown} className="relative flex min-h-0 flex-1 flex-col outline-none">
      {parentSeg && (
        <div className="flex h-7 shrink-0 items-center gap-1 border-t border-white/10 px-2">
          <button
            type="button"
            aria-label="Up one folder"
            className="grid size-6 shrink-0 place-items-center rounded-sm text-fg/80 hover:bg-fg/10"
            onClick={() => useCanopy.getState().setCwd(place.id, parentSeg.id)}
          >
            <ArrowUp className="size-3.5" />
          </button>
          <nav className="flex min-w-0 items-center gap-0.5 overflow-hidden text-[11px] text-fg/75" aria-label="Folder path">
            {breadcrumbs.map((seg, idx) => (
              <span key={seg.id} className="flex min-w-0 items-center gap-0.5">
                {idx > 0 && <span className="opacity-50">/</span>}
                <button
                  type="button"
                  className="truncate rounded-sm px-1 hover:bg-fg/10 hover:text-fg"
                  onClick={() => useCanopy.getState().setCwd(place.id, seg.id)}
                >
                  {seg.name}
                </button>
              </span>
            ))}
          </nav>
        </div>
      )}
      <div
        ref={gridRef}
        className={
          place.view === "icons"
            ? `canopy-scroll canopy-scroll-gutter grid min-h-0 flex-1 content-start overflow-y-auto overflow-x-hidden pl-2 pr-2.5 pt-1.5 pb-6 ${iconGridGapClass(appearance.gridDensity)}`
            : "canopy-scroll canopy-scroll-gutter min-h-0 flex-1 overflow-y-auto overflow-x-hidden pl-1.5 pr-2 pt-1 pb-6"
        }
        style={
          place.view === "icons"
            ? { ...iconGridStyle(iconSize, appearance.gridDensity), ...scrollFadeMaskStyle(virtualOverflow.top, virtualOverflow.bottom) }
            : scrollFadeMaskStyle(virtualOverflow.top, virtualOverflow.bottom)
        }
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            setSelectedIds([]);
            setAnchorId(null);
          }
        }}
        onContextMenu={(event) => {
          if ((event.target as HTMLElement).closest("[data-entry-id]")) return;
          event.preventDefault();
          event.stopPropagation();
          setCtxMenu(null);
          setBgMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        {shown.length === 0 && <p className="col-span-full px-2 py-2 text-sm text-muted">{entries.length === 0 ? "Empty folder." : "Nothing matches."}</p>}
        {shown.map((entry) => {
          const isSelected = selectedIds.includes(entry.id);
          return (
            <div key={entry.id} data-entry-id={entry.id} className={overId === entry.id ? "rounded-lg bg-accent/15" : ""}>
              <button
                type="button"
                aria-pressed={isSelected}
                title={entry.name}
                className={
                  (place.view === "icons"
                    ? "flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-xs hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent"
                    : "flex h-10 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent") +
                  (isSelected ? " bg-accent/20 ring-1 ring-accent/50" : "")
                }
                onClick={(event) => {
                  if (dragged.current) return;
                  event.stopPropagation();
                  const hasMod = event.ctrlKey || event.metaKey || event.shiftKey;
                  const res = toggleSelect(
                    selectedIds,
                    anchorId,
                    entry.id,
                    shown.map((e) => e.id),
                    { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey },
                  );
                  setSelectedIds(res.selected);
                  setAnchorId(res.anchor);
                  if (res.selected.length > 1) {
                    useCanopy.setState({ status: `${res.selected.length} items selected` });
                  } else if (entry.kind === "file") {
                    useCanopy.getState().select(entry.id);
                  }
                  if (singleClickOpen && !hasMod && entry.kind === "dir") {
                    useCanopy.getState().setCwd(place.id, entry.id);
                    setSelectedIds([]);
                    setAnchorId(null);
                  }
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  if (!singleClickOpen && entry.kind === "dir") {
                    useCanopy.getState().setCwd(place.id, entry.id);
                    setSelectedIds([]);
                    setAnchorId(null);
                  }
                }}
                onPointerDown={(event) => startDrag(event, entry.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (!(selectedIds.length > 1 && selectedIds.includes(entry.id))) {
                    setSelectedIds([entry.id]);
                    setAnchorId(entry.id);
                  }
                  setCtxMenu({ x: event.clientX, y: event.clientY, entryId: entry.id, name: entry.name, kind: entry.kind });
                }}
              >
                <FileIcon kind={entry.kind} name={entry.name} box={box} />
                <span className={place.view === "icons" ? labelCls : "truncate"}>{entry.name}</span>
              </button>
            </div>
          );
        })}
      </div>
      {virtualOverflow.bottom && (
        <div className="pointer-events-none absolute inset-x-0 bottom-1 z-20 flex justify-center" aria-hidden="true">
          <span className="grid size-4 place-items-center rounded-full border border-white/12 bg-bg/75 text-fg/70 shadow-sm">
            <ChevronDown className="size-3" />
          </span>
        </div>
      )}
      {selectedIds.length > 1 && (
        <div className="pointer-events-auto sticky bottom-1 mx-auto my-1 flex w-fit items-center gap-2 rounded-full border border-line bg-bg/92 px-3 py-1 text-[11px] text-fg shadow-lg backdrop-blur-md">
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
            { type: "label", text: "Sort by" },
            ...(
              [
                ["name", "Name"],
                ["modified", "Date modified"],
                ["type", "Item type"],
                ["size", "Size"],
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
                  { type: "item" as const, label: "Ascending", checked: effDir === "asc", onSelect: () => useCanopy.getState().setPlaceSort(place.id, place.sort, "asc") },
                  { type: "item" as const, label: "Descending", checked: effDir === "desc", onSelect: () => useCanopy.getState().setPlaceSort(place.id, place.sort, "desc") },
                ]
              : []),
          ]}
        />
      )}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={
            (selectedIds.length > 1 && selectedIds.includes(ctxMenu.entryId)
              ? [
                  { type: "label", text: `${selectedIds.length} selected` },
                  {
                    type: "item",
                    label: `Remove ${selectedIds.length} items`,
                    danger: true,
                    onSelect: () => {
                      useCanopy.getState().batchRemoveVirtualNodes(selectedIds);
                      setSelectedIds([]);
                      setAnchorId(null);
                    },
                  },
                ]
              : ctxMenu.kind === "dir"
                ? [
                    { type: "label", text: ctxMenu.name },
                    { type: "item", label: "Open folder", onSelect: () => useCanopy.getState().setCwd(place.id, ctxMenu.entryId) },
                    {
                      type: "item",
                      label: "Copy path",
                      onSelect: () => {
                        void navigator.clipboard?.writeText(pathOf(nodes, ctxMenu.entryId));
                        useCanopy.setState({ status: "Path copied." });
                      },
                    },
                    { type: "separator" },
                    {
                      type: "item",
                      label: "Remove folder",
                      danger: true,
                      onSelect: () => {
                        useCanopy.getState().batchRemoveVirtualNodes([ctxMenu.entryId]);
                        setSelectedIds([]);
                        setAnchorId(null);
                      },
                    },
                  ]
                : [
                    { type: "label", text: ctxMenu.name },
                    { type: "item", label: "Inspect / Rename", onSelect: () => useCanopy.getState().select(ctxMenu.entryId) },
                    { type: "item", label: "Pin to Pinboard", onSelect: () => useCanopy.getState().pinNode(ctxMenu.entryId) },
                    {
                      type: "item",
                      label: "Copy path",
                      onSelect: () => {
                        void navigator.clipboard?.writeText(pathOf(nodes, ctxMenu.entryId));
                        useCanopy.setState({ status: "Path copied." });
                      },
                    },
                    { type: "separator" },
                    {
                      type: "item",
                      label: "Remove file",
                      danger: true,
                      onSelect: () => {
                        useCanopy.getState().batchRemoveVirtualNodes([ctxMenu.entryId]);
                        setSelectedIds([]);
                        setAnchorId(null);
                      },
                    },
                  ]) as ContextMenuItem[]
          }
        />
      )}
    </div>
  );
}
