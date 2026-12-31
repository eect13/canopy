import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, ChevronUp, ExternalLink, Eye, Lock, Monitor, MoreHorizontal, Plus, X } from "lucide-react";
import { pickFolder, revealInExplorer, runningInWindowsApp } from "@/lib/canopy/windows";
import { sortPatch } from "@/lib/canopy/layout";
import { isDiskPath, parentDiskPath } from "@/lib/canopy/paths";
import type { BorderStyle, Place, SortDir, SortKey, Tint, WindowsWallpaperInfo } from "@/lib/canopy/types";
import { effectiveSortDir, sortArrow } from "@/lib/canopy/sort";
import { useCanopy } from "@/lib/canopy/store";
import { buildBackdropFilter, buildPanelBackground, TINTS, tintOf } from "@/lib/canopy/tints";
import { pathOf, pathSegments } from "@/lib/canopy/vfs";
import { useBlurredWallpaper } from "@/lib/canopy/wallpaperBlurCache";
import { AppIconTile } from "./AppIconTile";
import { AppPickerModal } from "./AppPickerModal";
import { AppsView } from "./AppsView";
import { PortalView } from "./PortalView";
import { ShelfView } from "./ShelfView";
import { IconButton } from "./ui";

const SORTS: Array<{ value: SortKey; label: string }> = [
  { value: "name", label: "Name" },
  { value: "type", label: "Type" },
  { value: "size", label: "Size" },
  { value: "modified", label: "Modified" },
  { value: "custom", label: "Custom" },
];

export const PlaceFrame = memo(function PlaceFrame({
  place,
  cleanBoard = false,
  scale = 1,
  liveWallpaper = null,
}: {
  place: Place;
  cleanBoard?: boolean;
  scale?: number;
  liveWallpaper?: WindowsWallpaperInfo | null;
}) {
  const quietHeader = cleanBoard;
  const [menu, setMenu] = useState(false);
  const [lookOpen, setLookOpen] = useState(false);
  const [renamingTitle, setRenamingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(place.title);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [appPickerOpen, setAppPickerOpen] = useState(false);
  const [peek, setPeek] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [addTabOpen, setAddTabOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [folderDraft, setFolderDraft] = useState(place.location);
  const [menuBox, setMenuBox] = useState({ top: 8, left: 8 });
  const menuRef = useRef<HTMLDivElement>(null);
  const hidden = useCanopy((state) => !place.excludeFromQuickHide && state.hiddenDisplayIds.includes(place.displayId));
  const dropTarget = useCanopy((state) => state.dropTargetId === place.id);
  const isMergeTarget = useCanopy((state) => state.mergeTargetId === place.id);
  const highlighted = useCanopy((state) => state.highlightedPlaceId === place.id);
  const appearance = useCanopy((state) => state.appearance);
  const privacyMode = useCanopy((state) => state.privacyMode);
  const peekMode = useCanopy((state) => state.peekMode);
  const lockLayout = useCanopy((state) => state.lockLayout);
  const performanceMode = useCanopy((state) => state.performanceMode);
  const doubleClickRollUp = useCanopy((state) => state.doubleClickRollUp);
  const hoverPeekRolledUp = useCanopy((state) => state.hoverPeekRolledUp);
  const parentId = useCanopy((state) => {
    if (place.kind !== "portal" || isDiskPath(place.location) || !place.cwdId || place.cwdId === place.rootId) {
      return undefined;
    }
    return pathSegments(state.nodes, place.cwdId).at(-2)?.id;
  });
  const isDisk = isDiskPath(place.location);
  const diskParent = place.kind === "portal" && isDisk ? parentDiskPath(place.location) : null;
  const menuNodes = menu && place.kind === "portal" ? useCanopy.getState().nodes : [];
  const folders = menu && place.kind === "portal" ? menuNodes.filter((node) => node.kind === "dir").map((node) => pathOf(menuNodes, node.id)) : [];
  const displays = menu ? useCanopy.getState().displays : [];
  const virtualFolder = place.kind === "portal" && !!place.cwdId && !isDisk;
  const diskFolder = place.kind === "portal" && isDisk && runningInWindowsApp();
  const rolled = place.collapsed && !peek;
  const tabs = place.tabs ?? [];
  const hasTabs = tabs.length > 0;
  const isApps = place.kind === "apps";
  const miniApps = isApps ? (place.apps ?? []).slice(0, 4) : [];
  const badge = isApps ? "App Fence" : hasTabs ? "Tabbed" : place.kind === "shelf" ? "Pinboard" : isDisk ? "Local" : "Sample";
  const effOpacity = place.opacity ?? appearance.opacity;
  const effBlurPx = performanceMode ? 0 : (place.blurPx ?? appearance.blurPx);
  const effBorder: BorderStyle = place.borderStyle ?? appearance.borderStyle;
  const effCustomTint = place.customTint !== undefined ? place.customTint : appearance.customTintColor;
  const hasOverride =
    place.opacity !== undefined ||
    place.blurPx !== undefined ||
    place.borderStyle !== undefined ||
    place.customTint !== undefined ||
    (place.tint ?? "none") !== appearance.defaultTint;
  const bgStyle = buildPanelBackground(place.tint, effOpacity, appearance.tintStrength, effCustomTint);
  const backdropCss = performanceMode ? undefined : buildBackdropFilter(effBlurPx);
  const liveBlurSlice = Boolean(
    !performanceMode && cleanBoard && appearance.liveWallpaperBlur && liveWallpaper?.dataUrl && effBlurPx > 0 && effOpacity < 100,
  );
  const preBlurredUrl = useBlurredWallpaper(liveWallpaper, effBlurPx, liveBlurSlice);
  const effSortDir: SortDir = effectiveSortDir(place.sort, place.sortDir);
  const liveBgFit =
    liveWallpaper?.fit === "fit"
      ? { backgroundSize: "contain", backgroundRepeat: "no-repeat", backgroundPosition: "center" }
      : liveWallpaper?.fit === "stretch"
        ? { backgroundSize: "100% 100%", backgroundRepeat: "no-repeat", backgroundPosition: "center" }
        : liveWallpaper?.fit === "center"
          ? { backgroundSize: "auto", backgroundRepeat: "no-repeat", backgroundPosition: "center" }
          : liveWallpaper?.fit === "tile"
            ? { backgroundSize: "auto", backgroundRepeat: "repeat", backgroundPosition: "top left" }
            : { backgroundSize: "cover", backgroundRepeat: "no-repeat", backgroundPosition: "center" };
  const borderClass =
    effBorder === "none"
      ? "border border-transparent "
      : effBorder === "crisp"
        ? "border border-white/25 "
        : effBorder === "accent"
          ? "border border-accent/65 "
          : "border border-line/80 ";
  const shadowClass = appearance.shadow === "none" ? "" : appearance.shadow === "deep" ? "shadow-2xl " : "shadow-lg ";
  const isMinimal = appearance.headerStyle === "minimal";
  const headerHeight = isMinimal ? 32 : 44;
  const headerClass =
    appearance.headerStyle === "filled"
      ? "bg-bg/45 border-b border-white/12 "
      : appearance.headerStyle === "autohide"
        ? !rolled && !hovered && !menu
          ? "opacity-25 focus-within:opacity-100 transition-opacity "
          : "opacity-100 transition-opacity "
        : isMinimal
          ? "bg-transparent "
          : "border-b border-white/8 ";
  const titleSizeClass =
    appearance.titleSize === "compact" ? "text-xs " : appearance.titleSize === "large" ? "text-base " : "text-sm ";

  useEffect(() => {
    if (menu) setFolderDraft(place.location);
    else setLookOpen(false);
  }, [menu, place.location]);

  useEffect(() => {
    if (!renamingTitle) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [renamingTitle]);

  function beginTitleRename() {
    setTitleDraft(place.title);
    setMenu(false);
    setRenamingTitle(true);
  }

  function commitTitleRename() {
    const trimmed = titleDraft.trim();
    setRenamingTitle(false);
    if (trimmed && trimmed !== place.title) {
      useCanopy.getState().updatePlace(place.id, { title: trimmed });
    }
  }

  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const box = menuRef.current.getBoundingClientRect();
    const pad = 8;
    let top = menuBox.top;
    let left = menuBox.left;
    if (box.bottom > window.innerHeight - pad) top -= box.bottom - (window.innerHeight - pad);
    if (box.right > window.innerWidth - pad) left -= box.right - (window.innerWidth - pad);
    top = Math.max(pad, top);
    left = Math.max(pad, left);
    if (Math.abs(top - menuBox.top) > 1 || Math.abs(left - menuBox.left) > 1) setMenuBox({ top, left });
  }, [menu, menuBox, lookOpen]);

  function onMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).tagName === "INPUT") return;
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]:not(:disabled)') ?? []);
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    }
  }

  function onBarPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || lockLayout) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, button, select")) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = place.x;
    const originY = place.y;
    let moved = false;
    let rafId: number | null = null;
    let latestEv: globalThis.PointerEvent | null = null;

    const hitTestMerge = (clientX: number, clientY: number): string | null => {
      const store = useCanopy.getState();
      const page = store.pages.find((p) => p.id === store.pageId);
      if (!page) return null;
      const surface = (event.currentTarget.closest("[data-place-id]")?.parentElement) as HTMLElement | null;
      const rect = surface?.getBoundingClientRect();
      if (!rect) return null;
      const px = (clientX - rect.left) / scale;
      const py = (clientY - rect.top) / scale;
      for (const other of page.places) {
        if (other.id === place.id || other.displayId !== place.displayId) continue;
        const otherH = 44;
        if (px >= other.x && px <= other.x + other.w && py >= other.y && py <= other.y + otherH) {
          return other.id;
        }
      }
      return null;
    };

    const flush = () => {
      rafId = null;
      const ev = latestEv;
      if (!ev) return;
      const nextX = originX + (ev.clientX - startX) / scale;
      const nextY = originY + (ev.clientY - startY) / scale;
      useCanopy.getState().movePlace(place.id, nextX, nextY, false);
      // Require holding Shift to merge fences into tabs so rearranging never merges accidentally
      useCanopy.getState().setMergeTarget(ev.shiftKey ? hitTestMerge(ev.clientX, ev.clientY) : null);
    };

    const move = (ev: globalThis.PointerEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 4) moved = true;
      if (!moved) return;
      latestEv = ev;
      if (rafId === null) rafId = window.requestAnimationFrame(flush);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      const store = useCanopy.getState();
      const mergeId = store.mergeTargetId;
      store.setMergeTarget(null);
      store.setAlignGuides([]);
      if (moved && mergeId && mergeId !== place.id) {
        store.mergePlacesIntoTabs(place.id, mergeId);
        return;
      }
      const ev = latestEv;
      if (moved && ev) {
        const finalX = originX + (ev.clientX - startX) / scale;
        const finalY = originY + (ev.clientY - startY) / scale;
        store.movePlace(place.id, finalX, finalY, true);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function onResizePointerDown(event: ReactPointerEvent<HTMLButtonElement>, dir: "e" | "s" | "se" = "se") {
    if (lockLayout) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    try {
      handle.setPointerCapture(pointerId);
    } catch {
      // Ignore capture errors on synthetic events.
    }
    const startX = event.clientX;
    const startY = event.clientY;
    const originW = place.w;
    const originH = place.h;
    let rafId: number | null = null;
    let latestEv: globalThis.PointerEvent | null = null;
    const flush = () => {
      rafId = null;
      const ev = latestEv;
      if (!ev) return;
      const nextW = dir === "s" ? originW : originW + (ev.clientX - startX) / scale;
      const nextH = dir === "e" ? originH : originH + (ev.clientY - startY) / scale;
      useCanopy.getState().resizePlace(place.id, nextW, nextH, false);
    };
    const move = (ev: globalThis.PointerEvent) => {
      latestEv = ev;
      if (rafId === null) rafId = window.requestAnimationFrame(flush);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      try {
        if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      } catch {
        // Ignore release errors if element unmounted.
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      const ev = latestEv;
      if (ev) {
        const finalW = dir === "s" ? originW : originW + (ev.clientX - startX) / scale;
        const finalH = dir === "e" ? originH : originH + (ev.clientY - startY) / scale;
        useCanopy.getState().resizePlace(place.id, finalW, finalH, true);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function chooseSort(sort: SortKey, dir?: SortDir) {
    if (sort === "custom" && !isApps && !isDisk) {
      useCanopy.getState().updatePlace(place.id, sortPatch(place, useCanopy.getState().nodes, sort));
      setMenu(false);
      return;
    }
    useCanopy.getState().setPlaceSort(place.id, sort, dir);
    setMenu(false);
  }

  function chooseTint(nextTint: Tint) {
    useCanopy.getState().updatePlace(place.id, {
      tint: nextTint,
      customTint: appearance.customTintColor ? "" : undefined,
    });
  }

  function toggleCollapsed() {
    const nextCollapsed = !place.collapsed;
    useCanopy.getState().updatePlace(place.id, { collapsed: nextCollapsed });
    setPeek(false);
  }

  function createEntry(kind: "file" | "dir") {
    const name = draft.trim();
    if (!name) return;
    if (diskFolder) {
      if (kind === "dir") void useCanopy.getState().createDiskSubfolder(place.location, name);
      else void useCanopy.getState().createDiskFileEntry(place.location, name);
      setDraft("");
      setMenu(false);
      return;
    }
    if (!place.cwdId || isDisk) return;
    if (kind === "file") useCanopy.getState().addFile(place.cwdId, name);
    else useCanopy.getState().addFolder(place.cwdId, name);
    setDraft("");
    setMenu(false);
  }

  function applyFolder() {
    useCanopy.getState().setLocation(place.id, folderDraft);
    setMenu(false);
  }

  function browseFolder() {
    void pickFolder().then(
      (picked) => {
        if (!picked) {
          if (!runningInWindowsApp()) {
            useCanopy.setState({ status: "Browse opens on Windows. Type a folder like Downloads/Taxes, or a path such as C:\\Users\\You\\Desktop." });
          }
          return;
        }
        setFolderDraft(picked);
        useCanopy.getState().setLocation(place.id, picked);
        setMenu(false);
      },
      () => useCanopy.setState({ status: "Could not open that folder." }),
    );
  }

  const chameleonFade =
    appearance.chameleon && !hovered && !menu && !highlighted && !peek && !peekMode && !isMergeTarget && !dropTarget;
  const computedOpacity = hidden ? 0 : chameleonFade ? appearance.chameleonIdle / 100 : 1;
  const controlsVisible = !quietHeader || hovered || menu || rolled;
  const isCenter = appearance.titleAlign === "center";
  const isRight = appearance.titleAlign === "right";
  const titlePadClass = !controlsVisible
    ? "px-3 "
    : isCenter
      ? !quietHeader
        ? "px-[72px] "
        : "px-16 "
      : isRight
        ? !quietHeader
          ? "pl-[116px] pr-3 "
          : "pl-16 pr-3 "
        : !quietHeader
          ? "pl-3 pr-[116px] "
          : "pl-3 pr-16 ";
  const titleToneClass = isMinimal && !hovered && !menu && !rolled ? "text-fg/80 transition-colors " : "text-fg transition-colors ";

  return (
    <section
      data-place-id={place.id}
      data-place-kind={place.kind}
      aria-label={place.title}
      className={
        "place group/place absolute flex flex-col overflow-hidden transition-[opacity,box-shadow] duration-200 " +
        borderClass +
        shadowClass +
        (place.collapsed ? "place-peek " : "") +
        (menu || highlighted || isMergeTarget ? "z-40 " : peekMode ? "z-30 " : peek ? "z-20 " : "z-10 ") +
        (hidden ? "pointer-events-none " : "") +
        (isMergeTarget || dropTarget || highlighted ? "ring-2 ring-accent " : peekMode ? "ring-1 ring-accent/60 shadow-2xl " : "")
      }
      onDoubleClick={(event) => event.stopPropagation()}
      onPointerEnter={() => {
        setHovered(true);
        if (place.collapsed && hoverPeekRolledUp) setPeek(true);
      }}
      onPointerLeave={() => {
        setHovered(false);
        setPeek(false);
      }}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      style={{
        left: place.x,
        top: place.y,
        width: place.w,
        height: rolled ? headerHeight : place.h,
        borderRadius: `${appearance.radiusPx}px`,
        background: liveBlurSlice ? "transparent" : bgStyle,
        backdropFilter: liveBlurSlice ? undefined : backdropCss,
        WebkitBackdropFilter: liveBlurSlice ? undefined : backdropCss,
        isolation: "isolate",
        opacity: computedOpacity,
      }}
    >
      {liveBlurSlice && liveWallpaper && liveWallpaper.dataUrl && (
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
          <div
            style={
              preBlurredUrl
                ? {
                    position: "absolute",
                    left: -(place.x + liveWallpaper.workOffsetX),
                    top: -(place.y + liveWallpaper.workOffsetY),
                    width: liveWallpaper.screenWidth,
                    height: liveWallpaper.screenHeight,
                    backgroundColor: liveWallpaper.backgroundColor,
                    backgroundImage: `url("${preBlurredUrl}")`,
                    backgroundSize: "100% 100%",
                    backgroundRepeat: "no-repeat",
                  }
                : {
                    position: "absolute",
                    left: -(place.x + liveWallpaper.workOffsetX),
                    top: -(place.y + liveWallpaper.workOffsetY),
                    width: liveWallpaper.screenWidth,
                    height: liveWallpaper.screenHeight,
                    backgroundColor: liveWallpaper.backgroundColor,
                    backgroundImage: `url("${liveWallpaper.dataUrl}")`,
                    ...liveBgFit,
                    filter: `blur(${effBlurPx}px) saturate(130%)`,
                  }
            }
          />
          <div className="absolute inset-0" style={{ background: bgStyle }} />
        </div>
      )}
      {isMergeTarget && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-accent/15 backdrop-blur-[1px]">
          <span className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-ink shadow-lg">
            Drop to merge as tab
          </span>
        </div>
      )}
      <div
        className={
          `relative z-10 flex ${isMinimal ? "h-8" : "h-11"} shrink-0 items-center ` +
          (lockLayout ? "cursor-default " : "cursor-grab active:cursor-grabbing ") +
          headerClass
        }
        onPointerDown={(event) => {
          if (event.button !== 0 || renamingTitle) return;
          if ((event.target as HTMLElement).closest("input, button, select")) return;
          onBarPointerDown(event);
        }}
        onDoubleClick={(event) => {
          if (!doubleClickRollUp || renamingTitle || (event.target as HTMLElement).closest("input, button")) return;
          toggleCollapsed();
        }}
        onContextMenu={(event) => {
          if ((event.target as HTMLElement).tagName === "INPUT") return;
          event.preventDefault();
          event.stopPropagation();
          const menuW = 224;
          setMenuBox({
            top: event.clientY + 2,
            left: Math.max(8, Math.min(event.clientX, window.innerWidth - menuW - 8)),
          });
          setMenu(true);
        }}
      >
        {renamingTitle ? (
          <input
            ref={titleInputRef}
            aria-label="Panel name"
            value={titleDraft}
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(event) => setTitleDraft(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") commitTitleRename();
              else if (event.key === "Escape") setRenamingTitle(false);
            }}
            onBlur={commitTitleRename}
            className="relative z-10 mx-2 h-7 min-w-0 flex-1 rounded-sm border border-accent bg-bg px-1.5 text-sm font-medium outline-none"
          />
        ) : (
          <span
            className={
              `block w-full truncate font-medium select-none ${titleSizeClass}` +
              titleToneClass +
              titlePadClass +
              (isCenter ? "text-center " : isRight ? "text-right " : "text-left ") +
              (appearance.labelShadow ? "[text-shadow:0_1px_2px_rgba(0,0,0,0.65)]" : "")
            }
          >
            {place.title}
          </span>
        )}
        {!renamingTitle && !quietHeader && isCenter && (
          <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 shrink-0 rounded-full border border-white/15 bg-bg/40 px-1.5 py-0.5 text-[10px] text-fg/80">
            {badge}
          </span>
        )}
        {!renamingTitle && (
          <div
            className={
              "absolute inset-y-0 flex items-center gap-0.5 transition-opacity " +
              (isRight ? "left-1.5 " : "right-1.5 ") +
              (controlsVisible ? "opacity-100 " : "pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100 ")
            }
          >
            {isRight ? (
              <>
                <IconButton
                  aria-label="Panel actions"
                  aria-expanded={menu}
                  className="size-7 border-0"
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    const menuW = 224;
                    setMenuBox({
                      top: rect.bottom + 4,
                      left: Math.max(8, Math.min(rect.left, window.innerWidth - menuW - 8)),
                    });
                    setMenu((open) => !open);
                  }}
                >
                  <MoreHorizontal className="size-4" />
                </IconButton>
                <IconButton aria-label={place.collapsed ? "Expand" : "Collapse"} className="size-7 border-0" onClick={toggleCollapsed}>
                  {place.collapsed ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
                </IconButton>
                {!quietHeader && (
                  <span className="shrink-0 rounded-full border border-white/15 bg-bg/40 px-1.5 py-0.5 text-[10px] text-fg/80">
                    {badge}
                  </span>
                )}
                {privacyMode && (
                  <span title="Privacy mode active" className="grid size-5 shrink-0 place-items-center rounded-full bg-bg/55 text-accent">
                    <Lock className="size-3" />
                  </span>
                )}
                {place.excludeFromQuickHide && (
                  <span title="Excluded from Quick Hide (always visible)" className="grid size-5 shrink-0 place-items-center rounded-full bg-accent/20 text-accent">
                    <Eye className="size-3" />
                  </span>
                )}
                {rolled && miniApps.length > 0 && (
                  <div className="flex shrink-0 items-center gap-0.5" aria-hidden="true">
                    {miniApps.map((app) => (
                      <AppIconTile key={app.id} glyph={app.glyph} color={app.color} target={app.target} size="mini" />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                {rolled && miniApps.length > 0 && (
                  <div className="flex shrink-0 items-center gap-0.5" aria-hidden="true">
                    {miniApps.map((app) => (
                      <AppIconTile key={app.id} glyph={app.glyph} color={app.color} target={app.target} size="mini" />
                    ))}
                  </div>
                )}
                {place.excludeFromQuickHide && (
                  <span title="Excluded from Quick Hide (always visible)" className="grid size-5 shrink-0 place-items-center rounded-full bg-accent/20 text-accent">
                    <Eye className="size-3" />
                  </span>
                )}
                {privacyMode && (
                  <span title="Privacy mode active" className="grid size-5 shrink-0 place-items-center rounded-full bg-bg/55 text-accent">
                    <Lock className="size-3" />
                  </span>
                )}
                {!quietHeader && !isCenter && (
                  <span className="shrink-0 rounded-full border border-white/15 bg-bg/40 px-1.5 py-0.5 text-[10px] text-fg/80">
                    {badge}
                  </span>
                )}
                <IconButton aria-label={place.collapsed ? "Expand" : "Collapse"} className="size-7 border-0" onClick={toggleCollapsed}>
                  {place.collapsed ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
                </IconButton>
                <IconButton
                  aria-label="Panel actions"
                  aria-expanded={menu}
                  className="size-7 border-0"
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    const menuW = 224;
                    setMenuBox({
                      top: rect.bottom + 4,
                      left: Math.max(8, Math.min(rect.right - menuW, window.innerWidth - menuW - 8)),
                    });
                    setMenu((open) => !open);
                  }}
                >
                  <MoreHorizontal className="size-4" />
                </IconButton>
              </>
            )}
          </div>
        )}
      </div>
      {menu &&
        createPortal(
          <div
            ref={menuRef}
            onKeyDown={onMenuKeyDown}
            className="canopy-scroll fixed z-50 grid w-56 max-h-[calc(100dvh-16px)] gap-0.5 overflow-x-hidden overflow-y-auto rounded-md border border-line bg-bg p-1 text-xs shadow-lg [&>*]:min-w-0"
            style={{ top: menuBox.top, left: menuBox.left, maxHeight: Math.max(180, Math.min(window.innerHeight - 16, 760)) }}
            role="menu"
          >
            <button
              type="button"
              role="menuitem"
              className="flex h-7 items-center gap-2 rounded-md px-2 text-left hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
              onClick={beginTitleRename}
            >
              <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
              Rename fence
            </button>
            <div className="mx-2 my-0.5 h-px bg-line" />
            {isApps && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="flex h-7 items-center gap-2 rounded-md px-2 text-left text-accent hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                  onClick={() => {
                    setMenu(false);
                    setAppPickerOpen(true);
                  }}
                >
                  <span className="size-1.5 shrink-0 rounded-full bg-accent" />
                  Insert apps…
                </button>
                <div className="mx-2 my-0.5 h-px bg-line" />
              </>
            )}
            {!isApps && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="flex h-7 items-center gap-2 rounded-md px-2 text-left hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                  onClick={() => {
                    useCanopy.getState().updatePlace(place.id, { view: place.view === "icons" ? "list" : "icons" });
                    setMenu(false);
                  }}
                >
                  <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
                  {place.view === "icons" ? "Show as list" : "Show as icons"}
                </button>
                <div className="mx-2 my-0.5 h-px bg-line" />
              </>
            )}
            <div className="flex items-center justify-between px-2 pt-0.5 pb-0.5">
              <p className="text-[10px] tracking-wide text-muted uppercase">Sort</p>
              {place.sort !== "custom" && (
                <div className="flex items-center gap-0.5 rounded-md border border-line/70 bg-bg/60 p-0.5 text-[10px]">
                  <button
                    type="button"
                    className={"rounded px-1.5 py-0.5 " + (effSortDir === "asc" ? "bg-accent text-accent-ink font-medium" : "text-muted hover:text-fg")}
                    onClick={() => chooseSort(place.sort, "asc")}
                  >
                    Asc ↑
                  </button>
                  <button
                    type="button"
                    className={"rounded px-1.5 py-0.5 " + (effSortDir === "desc" ? "bg-accent text-accent-ink font-medium" : "text-muted hover:text-fg")}
                    onClick={() => chooseSort(place.sort, "desc")}
                  >
                    Desc ↓
                  </button>
                </div>
              )}
            </div>
            {SORTS.map((sort) => {
              const active = place.sort === sort.value;
              return (
                <button
                  key={sort.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  className="flex h-7 items-center justify-between gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                  onClick={() => chooseSort(sort.value)}
                >
                  <span className="flex items-center gap-2">
                    <span className={"size-1.5 shrink-0 rounded-full " + (active ? "bg-accent" : "bg-transparent")} />
                    {sort.label}
                  </span>
                  {active && sort.value !== "custom" && (
                    <span className="text-[11px] font-medium text-accent">{sortArrow(effSortDir)}</span>
                  )}
                </button>
              );
            })}
            <div className="mx-2 my-1 h-px bg-line" />
            <button
              type="button"
              role="button"
              aria-expanded={lookOpen}
              onClick={() => setLookOpen((open) => !open)}
              className="flex h-8 items-center justify-between gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
            >
              <span className="flex items-center gap-2">
                <span
                  className="size-2.5 shrink-0 rounded-full border border-white/30"
                  style={{ background: effCustomTint || tintOf(place.tint).swatch }}
                />
                <span>Fence look</span>
              </span>
              <span className="flex items-center gap-1 text-[11px] text-muted">
                <span>{hasOverride ? `${effOpacity}% · Custom` : `${effOpacity}%`}</span>
                {lookOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
              </span>
            </button>
            {lookOpen && (
              <div className="mx-1 grid gap-2 rounded-md border border-line/70 bg-surface/60 px-2 py-2">
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>Tint</span>
                  <span className="truncate pl-2 text-fg/90">{effCustomTint || tintOf(place.tint).label}</span>
                </div>
                <div className="grid grid-cols-8 gap-1" role="group" aria-label="Tint">
                  {TINTS.map((item) => {
                    const on = !effCustomTint && (place.tint ?? "none") === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={on}
                        aria-label={item.label}
                        title={item.label}
                        className={"size-5 justify-self-center rounded-full border ring-inset " + (on ? "border-fg ring-2 ring-fg" : "border-white/35")}
                        style={{ background: item.swatch }}
                        onClick={() => chooseTint(item.id)}
                      />
                    );
                  })}
                </div>
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>Custom color</span>
                  <input
                    aria-label="Fence custom tint color"
                    type="color"
                    value={effCustomTint || "#182016"}
                    onChange={(event) => useCanopy.getState().updatePlace(place.id, { customTint: event.target.value })}
                    className="h-6 w-9 cursor-pointer rounded border border-line bg-bg p-0.5"
                  />
                </div>
                <div className="grid gap-1">
                  <div className="flex items-center justify-between text-[11px] text-muted">
                    <span>Fence opacity</span>
                    <span className="text-fg/90">{place.opacity !== undefined ? `${place.opacity}%` : `Global (${appearance.opacity}%)`}</span>
                  </div>
                  <input
                    aria-label="Fence opacity override"
                    type="range"
                    min={0}
                    max={100}
                    value={effOpacity}
                    onChange={(event) => useCanopy.getState().updatePlace(place.id, { opacity: Number(event.target.value) })}
                    className="h-4 w-full accent-accent"
                  />
                </div>
                <div className="grid gap-1">
                  <div className="flex items-center justify-between text-[11px] text-muted">
                    <span>Fence blur</span>
                    <span className="text-fg/90">{place.blurPx !== undefined ? `${place.blurPx}px` : `Global (${appearance.blurPx}px)`}</span>
                  </div>
                  <input
                    aria-label="Fence blur override"
                    type="range"
                    min={0}
                    max={40}
                    value={effBlurPx}
                    onChange={(event) => useCanopy.getState().updatePlace(place.id, { blurPx: Number(event.target.value) })}
                    className="h-4 w-full accent-accent"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {(["none", "hairline", "crisp", "accent"] as const).map((b) => (
                    <button
                      key={b}
                      type="button"
                      aria-pressed={place.borderStyle === b}
                      onClick={() => useCanopy.getState().updatePlace(place.id, { borderStyle: b })}
                      className={
                        (place.borderStyle === b
                          ? "border-accent/60 bg-accent/15 text-accent "
                          : "border-line bg-surface text-muted hover:text-fg ") +
                        "rounded-full border px-1.5 py-0.5 text-[10px] capitalize"
                      }
                    >
                      {b}
                    </button>
                  ))}
                </div>
                {hasOverride && (
                  <button
                    type="button"
                    onClick={() =>
                      useCanopy.getState().updatePlace(place.id, {
                        tint: appearance.defaultTint,
                        opacity: undefined,
                        blurPx: undefined,
                        borderStyle: undefined,
                        customTint: undefined,
                      })
                    }
                    className="h-6 rounded-md border border-line text-[10px] text-muted hover:bg-surface-2 hover:text-fg"
                  >
                    Reset look to global
                  </button>
                )}
              </div>
            )}
            {place.kind === "portal" && (
              <>
                <div className="mx-2 my-0.5 h-px bg-line" />
                <form
                  className="grid min-w-0 gap-1 px-2 py-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    applyFolder();
                  }}
                >
                  <label className="text-[10px] tracking-wide text-muted uppercase" htmlFor={`folder-${place.id}`}>
                    Folder
                  </label>
                  <input
                    id={`folder-${place.id}`}
                    list={`folders-${place.id}`}
                    aria-label="Folder location"
                    value={folderDraft}
                    placeholder={"Downloads/Taxes or C:\\Folder"}
                    onChange={(event) => setFolderDraft(event.target.value)}
                    className="h-7 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-xs outline-none"
                  />
                  <datalist id={`folders-${place.id}`}>
                    {folders.map((folder) => (
                      <option key={folder} value={folder} />
                    ))}
                  </datalist>
                  <div className="grid grid-cols-2 gap-1">
                    <button type="submit" className="h-7 rounded-md border border-line bg-surface-2 text-xs">
                      Use
                    </button>
                    <button type="button" className="h-7 rounded-md border border-line text-xs" onClick={browseFolder}>
                      Browse
                    </button>
                  </div>
                </form>
              </>
            )}
            {place.kind === "shelf" && (
              <button
                type="button"
                role="menuitem"
                className="flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                onClick={() => {
                  useCanopy.getState().addNote(place.id);
                  setMenu(false);
                }}
              >
                <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
                Add note
              </button>
            )}
            {(virtualFolder || diskFolder) && (
              <form
                className="grid min-w-0 gap-1 px-2 py-1"
                onSubmit={(event) => {
                  event.preventDefault();
                  createEntry("file");
                }}
              >
                <input
                  aria-label="New name"
                  value={draft}
                  placeholder={diskFolder ? "New file or folder name" : "New name"}
                  onChange={(event) => setDraft(event.target.value)}
                  className="h-7 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-xs outline-none"
                />
                <div className="grid grid-cols-2 gap-1">
                  <button type="submit" disabled={!draft.trim()} className="h-7 rounded-md border border-line bg-surface-2 text-xs disabled:opacity-40">
                    File
                  </button>
                  <button type="button" disabled={!draft.trim()} className="h-7 rounded-md border border-line text-xs disabled:opacity-40" onClick={() => createEntry("dir")}>
                    Folder
                  </button>
                </div>
              </form>
            )}
            {runningInWindowsApp() && isDisk && (
              <button
                type="button"
                role="menuitem"
                className="flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                onClick={() => {
                  setMenu(false);
                  void revealInExplorer(place.location).catch((err: unknown) => {
                    useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open File Explorer." });
                  });
                }}
              >
                <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
                Open in File Explorer
              </button>
            )}
            {(parentId || diskParent) && (
              <button
                type="button"
                role="menuitem"
                className="flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                onClick={() => {
                  if (diskParent) useCanopy.getState().setLocation(place.id, diskParent);
                  else if (parentId) useCanopy.getState().setCwd(place.id, parentId);
                  setMenu(false);
                }}
              >
                <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
                Up one folder
              </button>
            )}
            <div className="mx-2 my-0.5 h-px bg-line" />
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={place.excludeFromQuickHide === true}
              className="flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
              onClick={() => {
                useCanopy.getState().updatePlace(place.id, { excludeFromQuickHide: !place.excludeFromQuickHide });
                setMenu(false);
              }}
            >
              <span className={"size-1.5 shrink-0 rounded-full " + (place.excludeFromQuickHide ? "bg-accent" : "bg-transparent")} />
              Keep visible on Quick Hide
            </button>
            {displays.length > 1 && (
              <>
                <p className="px-2 pt-1.5 text-[10px] tracking-wide text-muted uppercase">Move to Display</p>
                {displays
                  .filter((d) => d.id !== place.displayId)
                  .map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      role="menuitem"
                      className="flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
                      onClick={() => {
                        useCanopy.getState().movePlaceToDisplay(place.id, d.id);
                        setMenu(false);
                      }}
                    >
                      <Monitor className="size-3 shrink-0 text-accent" />
                      <span className="truncate">{d.name}</span>
                    </button>
                  ))}
              </>
            )}
            <button
              type="button"
              role="menuitem"
              className="flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
              onClick={() => {
                useCanopy.getState().duplicatePlace(place.id);
                setMenu(false);
              }}
            >
              <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
              Duplicate
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs text-danger hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
              onClick={() => {
                useCanopy.getState().removePlace(place.id);
                setMenu(false);
              }}
            >
              <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
              Delete
            </button>
          </div>,
          document.body,
        )}
      {!rolled && hasTabs && (
        <div className="relative z-10 flex h-8 shrink-0 items-center gap-1 overflow-x-auto border-t border-white/10 bg-bg/25 px-1.5" role="tablist" aria-label={`${place.title} tabs`}>
          {tabs.map((tab) => {
            const active = tab.id === place.activeTabId;
            return (
              <div
                key={tab.id}
                className={
                  (active ? "bg-fg/15 text-fg " : "text-fg/65 hover:bg-fg/10 hover:text-fg ") +
                  "flex h-6 shrink-0 items-center gap-1 rounded-sm px-2 text-xs"
                }
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className="truncate"
                  onClick={() => useCanopy.getState().selectPanelTab(place.id, tab.id)}
                >
                  {tab.title}
                </button>
                {tabs.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label={`Detach ${tab.title} tab`}
                      title="Detach into its own fence"
                      className="grid size-4 place-items-center rounded-sm opacity-55 hover:opacity-100"
                      onClick={() => useCanopy.getState().detachPanelTab(place.id, tab.id)}
                    >
                      <ExternalLink className="size-2.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Close ${tab.title} tab`}
                      title="Close tab"
                      className="grid size-4 place-items-center rounded-sm opacity-55 hover:opacity-100"
                      onClick={() => useCanopy.getState().removePanelTab(place.id, tab.id)}
                    >
                      <X className="size-2.5" />
                    </button>
                  </>
                )}
              </div>
            );
          })}
          {addTabOpen ? (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                className="h-6 rounded-sm bg-fg/10 px-1.5 text-[10px] hover:bg-fg/20"
                onClick={() => {
                  useCanopy.getState().addPanelTab(place.id, "Apps", "", "apps");
                  setAddTabOpen(false);
                }}
              >
                +Apps
              </button>
              <button
                type="button"
                className="h-6 rounded-sm bg-fg/10 px-1.5 text-[10px] hover:bg-fg/20"
                onClick={() => {
                  useCanopy.getState().addPanelTab(place.id, "Desktop", "Desktop", "portal");
                  setAddTabOpen(false);
                }}
              >
                +Folder
              </button>
              <button
                type="button"
                className="h-6 rounded-sm bg-fg/10 px-1.5 text-[10px] hover:bg-fg/20"
                onClick={() => {
                  useCanopy.getState().addPanelTab(place.id, "Pinboard", "", "shelf");
                  setAddTabOpen(false);
                }}
              >
                +Pins
              </button>
              <button
                type="button"
                aria-label="Cancel add tab"
                className="grid size-5 place-items-center rounded-sm text-fg/60 hover:text-fg"
                onClick={() => setAddTabOpen(false)}
              >
                <X className="size-2.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label="Add tab"
              title="Add App, Folder, or Pinboard tab"
              className="grid size-6 shrink-0 place-items-center rounded-sm text-fg/65 hover:bg-fg/10 hover:text-fg"
              onClick={() => setAddTabOpen(true)}
            >
              <Plus className="size-3" />
            </button>
          )}
        </div>
      )}
      {!rolled && (
        <div className={"relative z-10 flex min-h-0 flex-1 flex-col " + (privacyMode ? "blur-sm select-none pointer-events-none transition-[filter]" : "transition-[filter]")}>
          {isApps ? (
            <AppsView place={place} onOpenPicker={() => setAppPickerOpen(true)} />
          ) : place.kind === "portal" ? (
            <PortalView place={place} />
          ) : (
            <ShelfView place={place} />
          )}
        </div>
      )}
      {!rolled && !lockLayout && (
        <>
          <button
            type="button"
            aria-label="Resize panel width"
            tabIndex={-1}
            className={`absolute z-20 ${isMinimal ? "top-8" : "top-11"} right-0 bottom-5 w-2 cursor-ew-resize bg-transparent`}
            onPointerDown={(event) => onResizePointerDown(event, "e")}
          />
          <button
            type="button"
            aria-label="Resize panel height"
            tabIndex={-1}
            className="absolute z-20 right-5 bottom-0 left-2 h-2 cursor-ns-resize bg-transparent"
            onPointerDown={(event) => onResizePointerDown(event, "s")}
          />
          <button
            type="button"
            aria-label="Resize panel"
            className="absolute z-30 right-0 bottom-0 grid size-6 cursor-nwse-resize place-items-end p-1.5 opacity-0 transition-opacity group-hover/place:opacity-65 hover:!opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent"
            onPointerDown={(event) => onResizePointerDown(event, "se")}
          >
            <span className="block size-2 rounded-br-[2px] border-r-2 border-b-2 border-fg/45" aria-hidden="true" />
          </button>
        </>
      )}
      {appPickerOpen && <AppPickerModal placeId={place.id} onClose={() => setAppPickerOpen(false)} />}
    </section>
  );
});
