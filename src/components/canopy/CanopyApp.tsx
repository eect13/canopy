import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  BringToFront,
  Camera,
  Eye,
  EyeOff,
  Layers,
  LayoutGrid,
  Lock,
  Monitor,
  Palette,
  Power,
  RotateCcw,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import { chosenMoves } from "@/lib/canopy/organizer";
import { flushPendingWriteAsync, useCanopy } from "@/lib/canopy/store";
import { applyAccentCss } from "@/lib/canopy/tints";
import {
  hideMainWindow,
  listenTauriEvent,
  quitApp,
  runningInWindowsApp,
  setMinimizeToTray as invokeMinimizeToTray,
  setPeekHotkey as invokePeekHotkey,
  syncStartup,
} from "@/lib/canopy/windows";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { Inspector } from "./Inspector";

const AppearanceView = lazy(() => import("./AppearanceView").then((m) => ({ default: m.AppearanceView })));
const DesktopPreviewView = lazy(() => import("./DesktopPreviewView").then((m) => ({ default: m.DesktopPreviewView })));
const GuideView = lazy(() => import("./GuideView").then((m) => ({ default: m.GuideView })));
const OrganizerPanel = lazy(() => import("./OrganizerPanel").then((m) => ({ default: m.OrganizerPanel })));
const PagesPeekView = lazy(() => import("./PagesPeekView").then((m) => ({ default: m.PagesPeekView })));
const PanelsView = lazy(() => import("./PanelsView").then((m) => ({ default: m.PanelsView })));
const SettingsPanel = lazy(() => import("./SettingsPanel").then((m) => ({ default: m.SettingsPanel })));
const SnapshotsView = lazy(() => import("./SnapshotsView").then((m) => ({ default: m.SnapshotsView })));

type Section = "panels" | "preview" | "pages" | "autosort" | "appearance" | "snapshots" | "settings" | "guide";

const WALKTHROUGH_STEPS = [
  {
    title: "Welcome to Canopy",
    body: "Group your real Windows desktop shortcuts and folders into glass fences anchored directly on your wallpaper. They stay visible when you press Win+D.",
  },
  {
    title: "Arrange Fences",
    body: "Drag a title bar to move a fence, drag edges to resize, or right-click and drag empty wallpaper to draw a new one. Double-click empty wallpaper to hide or show all fences.",
  },
  {
    title: "Files, Tray & Admin Mode",
    body: "Drag files between fences or onto Recycle Bin. Open this Manager from the system tray icon, or enable Administrator mode in Settings to skip UAC prompts for Public Desktop items.",
  },
] as const;

export function CanopyApp() {
  const previewMoves = useCanopy((state) => state.previewMoves);
  const skippedIds = useCanopy((state) => state.skippedIds);
  const chosen = chosenMoves(previewMoves, skippedIds);
  const copies = chosen.filter((move) => move.action === "copy").length;
  const confirm = useCanopy((state) => state.confirm);
  const customWallpaper = useCanopy((state) => state.customWallpaper);
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const displays = useCanopy((state) => state.displays);
  const displayId = useCanopy((state) => state.displayId);
  const status = useCanopy((state) => state.status);
  const undoStack = useCanopy((state) => state.undoStack);
  const lastBatch = useCanopy((state) => state.lastBatch);
  const lastDeletedPlace = useCanopy((state) => state.lastDeletedPlace);
  const hasSeenTutorial = useCanopy((state) => state.hasSeenTutorial);
  const peekMode = useCanopy((state) => state.peekMode);
  const privacyMode = useCanopy((state) => state.privacyMode);
  const accentColor = useCanopy((state) => state.appearance.accentColor);
  const performanceMode = useCanopy((state) => state.performanceMode);
  const hidden = useCanopy((state) => state.hiddenDisplayIds.includes(state.displayId));
  const page = pages.find((item) => item.id === pageId) ?? pages[0];
  const placeCount = page?.places.filter((place) => place.displayId === displayId).length ?? 0;
  const totalPlaceCount = page?.places.length ?? 0;
  const activeDisplayName = displays.find((d) => d.id === displayId)?.name ?? "Active Display";
  const fencesBadge = displays.length > 1 ? `${placeCount}/${totalPlaceCount}` : String(placeCount);
  const fencesTitle =
    displays.length > 1
      ? `${placeCount} on ${activeDisplayName} · ${totalPlaceCount} total across ${displays.length} displays`
      : `${placeCount} ${placeCount === 1 ? "fence" : "fences"} on this page`;
  const undoCount = undoStack.at(-1)?.length ?? lastBatch.length;
  const isWindows = runningInWindowsApp();

  const [section, setSection] = useState<Section>("panels");
  const [walkStep, setWalkStep] = useState(0);
  const [navMenu, setNavMenu] = useState<{ x: number; y: number; sectionId?: Section; label?: string } | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let cancel = false;
    void (async () => {
      await useCanopy.getState().hydrateAsync();
      if (cancel) return;
      void syncStartup(useCanopy.getState().autoStart)
        .then((result) => {
          if (cancel) return;
          if (result.enabled !== useCanopy.getState().autoStart) useCanopy.getState().setAutoStart(result.enabled);
        })
        .catch(() => {});
      if (runningInWindowsApp()) {
        void invokeMinimizeToTray(useCanopy.getState().minimizeToTray);
        void invokePeekHotkey(useCanopy.getState().peekHotkey).catch(() => {});
        void useCanopy.getState().bootstrapWindowsDesktop(false);
      }
    })();
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!runningInWindowsApp()) return;
    const unsubs: Array<() => void> = [];
    let cancelled = false;
    const add = (promise: Promise<() => void>) => {
      void promise.then((unsub) => {
        if (cancelled) unsub();
        else unsubs.push(unsub);
      });
    };
    add(listenTauriEvent<void>("canopy:toggle-panels", () => useCanopy.getState().toggleHidden()));
    add(listenTauriEvent<void>("canopy:open-organizer", () => setSection("autosort")));
    add(listenTauriEvent<void>("canopy:open-guide", () => setSection("guide")));
    add(listenTauriEvent<void>("canopy:peek", () => useCanopy.getState().togglePeek()));
    add(listenTauriEvent<void>("canopy:toggle-privacy", () => useCanopy.getState().togglePrivacy()));
    add(listenTauriEvent<void>("canopy:new-apps-fence", () => useCanopy.getState().addPlace("apps")));
    add(listenTauriEvent<void>("canopy:new-folder-fence", () => useCanopy.getState().addPlace("portal")));
    add(
      listenTauriEvent<void>("canopy:toggle-win-icons", () => {
        const current = useCanopy.getState().hideWindowsDesktopIcons;
        void useCanopy.getState().setHideWindowsDesktopIcons(!current);
      }),
    );
    let autoSortTimer: number | null = null;
    add(
      listenTauriEvent<void>("canopy:disk-dirty", () => {
        const store = useCanopy.getState();
        store.bumpDisk();
        if (store.organizer.auto) {
          if (autoSortTimer !== null) window.clearTimeout(autoSortTimer);
          autoSortTimer = window.setTimeout(() => {
            autoSortTimer = null;
            const latest = useCanopy.getState();
            if (!latest.organizer.auto) return;
            if (latest.organizer.autoApply) void latest.runAutoApply();
            else void latest.preview();
          }, 1200);
        }
      }),
    );
    add(
      listenTauriEvent<{ paths: string[]; x: number; y: number }>("canopy:os-drop", (payload) => {
        if (!payload?.paths?.length) return;
        const el = document.elementFromPoint(payload.x, payload.y);
        const placeId = el?.closest("[data-place-id]")?.getAttribute("data-place-id");
        if (placeId) void useCanopy.getState().handleOsDrop(payload.paths, placeId);
      }),
    );
    add(listenTauriEvent<void>("canopy:state-sync", () => void useCanopy.getState().hydrateAsync({ fileOnly: true })));
    return () => {
      cancelled = true;
      if (autoSortTimer !== null) {
        window.clearTimeout(autoSortTimer);
        autoSortTimer = null;
      }
      for (const unsub of unsubs) unsub();
    };
  }, []);

  useEffect(() => {
    applyAccentCss(accentColor);
  }, [accentColor]);

  useEffect(() => {
    document.documentElement.dataset.performance = performanceMode ? "true" : "false";
  }, [performanceMode]);

  useEffect(() => {
    if (customWallpaper) {
      document.documentElement.style.setProperty("--desk-image", `url("${customWallpaper}")`);
    } else {
      document.documentElement.style.removeProperty("--desk-image");
    }
  }, [customWallpaper]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const store = useCanopy.getState();
      if (event.key === "Escape") {
        if (store.confirm) store.ask(null);
        else if (store.query) store.setQuery("");
        else if (store.searchWidget && (document.activeElement as HTMLElement | null)?.matches?.("[data-canopy-search]")) {
          store.setSearchWidget(false);
          (document.activeElement as HTMLElement | null)?.blur();
        } else if (store.selectedId || store.selectedDisk) {
          store.select(null);
          store.selectDisk(null);
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
        const target = event.target as HTMLElement | null;
        if (!target || (target.tagName !== "INPUT" && target.tagName !== "TEXTAREA" && target.tagName !== "SELECT")) {
          event.preventDefault();
          if (!store.searchWidget) store.setSearchWidget(true);
          window.requestAnimationFrame(() => {
            const el = document.querySelector<HTMLInputElement>("[data-canopy-search]");
            el?.focus();
            el?.select();
          });
          return;
        }
      }
      if (event.code === "Space" && store.peekHotkey !== "Off") {
        const matches =
          (store.peekHotkey === "Alt+Shift+Space" && event.altKey && event.shiftKey && !event.ctrlKey) ||
          (store.peekHotkey === "Ctrl+Alt+Space" && event.ctrlKey && event.altKey && !event.shiftKey) ||
          (store.peekHotkey === "Alt+Space" && event.altKey && !event.ctrlKey && !event.shiftKey);
        if (matches) {
          event.preventDefault();
          store.togglePeek();
          return;
        }
      }
      if (!store.keysOn) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "a") store.addPlace("apps");
      if (key === "n") store.addPlace("portal");
      if (key === "p") store.addPlace("shelf");
      if (key === "h") store.toggleHidden();
      if (key === "k") store.togglePeek();
      if (key === "o") setSection("autosort");
      if (key >= "1" && key <= "9") {
        const next = store.pages[Number(key) - 1];
        if (next) store.setPage(next.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    // On Windows, real-time filesystem events (`canopy:disk-dirty`) already trigger Auto-Sort preview.
    if (runningInWindowsApp()) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        const latest = useCanopy.getState();
        if (!latest.organizer.auto) return;
        if (latest.organizer.autoApply) void latest.runAutoApply();
        else void latest.preview();
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!confirm) {
      if (prevFocusRef.current) {
        prevFocusRef.current.focus();
        prevFocusRef.current = null;
      }
      return;
    }
    prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = modalRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    first?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !modalRef.current) return;
      const focusable = Array.from(modalRef.current.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex='0']"));
      if (focusable.length === 0) return;
      const idx = focusable.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey) {
        if (idx <= 0) {
          event.preventDefault();
          focusable[focusable.length - 1]?.focus();
        }
      } else if (idx === focusable.length - 1) {
        event.preventDefault();
        focusable[0]?.focus();
      }
    };
    window.addEventListener("keydown", trap);
    return () => window.removeEventListener("keydown", trap);
  }, [confirm]);

  useEffect(() => {
    if (hasSeenTutorial || confirm) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      useCanopy.getState().setHasSeenTutorial(true);
      setWalkStep(0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasSeenTutorial, confirm]);

  return (
    <div
      className="flex h-dvh overflow-hidden bg-bg text-fg"
      onContextMenu={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest("input, textarea, select, [contenteditable='true']")) return;
        if (event.defaultPrevented) return;
        event.preventDefault();
      }}
    >
      <aside
        className="flex w-56 shrink-0 flex-col border-r border-line bg-surface/60"
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setNavMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
          <img src="/favicon.svg" alt="" className="size-7 rounded-lg" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight">Canopy</p>
            <p className="truncate text-[11px] text-muted">{isWindows ? "Windows Companion" : "Web Preview"}</p>
          </div>
        </div>

        <nav className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-2.5 py-2" aria-label="Companion navigation">
          <NavGroup title="Desktop">
            <NavItem
              active={section === "preview"}
              onClick={() => setSection("preview")}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setNavMenu({ x: e.clientX, y: e.clientY, sectionId: "preview", label: isWindows ? "Desktop Canvas" : "Preview Canvas" });
              }}
              icon={<Monitor className="size-4" />}
            >
              {isWindows ? "Desktop Canvas" : "Preview Canvas"}
            </NavItem>
            <NavItem
              active={section === "panels"}
              onClick={() => setSection("panels")}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setNavMenu({ x: e.clientX, y: e.clientY, sectionId: "panels", label: "Fences" });
              }}
              icon={<LayoutGrid className="size-4" />}
              badge={fencesBadge}
              title={fencesTitle}
            >
              Fences
            </NavItem>
            <NavItem
              active={section === "pages"}
              onClick={() => setSection("pages")}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setNavMenu({ x: e.clientX, y: e.clientY, sectionId: "pages", label: "Pages & Peek" });
              }}
              icon={<Layers className="size-4" />}
              badge={String(pages.length)}
            >
              Pages &amp; Peek
            </NavItem>
          </NavGroup>

          <NavGroup title="Automation">
            <NavItem
              active={section === "autosort"}
              onClick={() => setSection("autosort")}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setNavMenu({ x: e.clientX, y: e.clientY, sectionId: "autosort", label: "Auto-Sort" });
              }}
              icon={<SlidersHorizontal className="size-4" />}
              dot={chosen.length > 0}
            >
              Auto-Sort
            </NavItem>
          </NavGroup>

          <NavGroup title="Customize">
            <NavItem
              active={section === "appearance"}
              onClick={() => setSection("appearance")}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setNavMenu({ x: e.clientX, y: e.clientY, sectionId: "appearance", label: "Appearance" });
              }}
              icon={<Palette className="size-4" />}
            >
              Appearance
            </NavItem>
            <NavItem
              active={section === "snapshots"}
              onClick={() => setSection("snapshots")}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setNavMenu({ x: e.clientX, y: e.clientY, sectionId: "snapshots", label: "Profiles" });
              }}
              icon={<Camera className="size-4" />}
            >
              Profiles
            </NavItem>
            <NavItem
              active={section === "settings"}
              onClick={() => setSection("settings")}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setNavMenu({ x: e.clientX, y: e.clientY, sectionId: "settings", label: "Settings" });
              }}
              icon={<Settings className="size-4" />}
            >
              Settings
            </NavItem>
            <NavItem
              active={section === "guide"}
              onClick={() => setSection("guide")}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setNavMenu({ x: e.clientX, y: e.clientY, sectionId: "guide", label: "Guide" });
              }}
              icon={<BookOpen className="size-4" />}
            >
              Guide
            </NavItem>
          </NavGroup>
        </nav>

        <div className="border-t border-line p-2.5">
          <p className="mb-1.5 px-1 text-[10px] font-medium tracking-wider text-muted uppercase">Quick Controls</p>
          <div className="grid grid-cols-3 gap-1">
            <QuickToggle active={peekMode} label="Peek" onClick={() => useCanopy.getState().togglePeek()}>
              <BringToFront className="size-3.5" />
            </QuickToggle>
            <QuickToggle active={privacyMode} label="Privacy" onClick={() => useCanopy.getState().togglePrivacy()}>
              <Lock className="size-3.5" />
            </QuickToggle>
            <QuickToggle active={hidden} label={hidden ? "Show" : "Hide"} onClick={() => useCanopy.getState().toggleHidden()}>
              {hidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
            </QuickToggle>
          </div>
          {isWindows && (
            <div className="mt-2 grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => void hideMainWindow()}
                title="Hide this Manager window to tray while keeping your desktop fences live"
                className="h-8 rounded-lg border border-line bg-bg px-2 text-[11px] font-medium text-fg/85 hover:bg-surface-2 hover:text-fg"
              >
                Keep in Tray
              </button>
              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    await flushPendingWriteAsync();
                    await quitApp();
                  })();
                }}
                title="Exit Canopy completely and restore Windows desktop icons"
                className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-danger/35 bg-danger/10 px-2 text-[11px] font-medium text-danger hover:bg-danger/20"
              >
                <Power className="size-3" />
                Quit
              </button>
            </div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-bg">
        <main className="min-h-0 flex-1 overflow-auto">
          <Suspense fallback={<div className="p-6 text-xs text-muted">Loading…</div>}>
            {section === "panels" && <PanelsView onOpenPreview={() => setSection("preview")} />}
            {section === "preview" && <DesktopPreviewView />}
            {section === "pages" && <PagesPeekView />}
            {section === "autosort" && <OrganizerPanel />}
            {section === "appearance" && <AppearanceView />}
            {section === "snapshots" && <SnapshotsView />}
            {section === "settings" && <SettingsPanel />}
            {section === "guide" && (
              <GuideView
                onReplayWalkthrough={() => {
                  setWalkStep(0);
                  useCanopy.getState().setHasSeenTutorial(false);
                }}
              />
            )}
          </Suspense>
        </main>

        <footer className="flex h-8 shrink-0 items-center gap-2 border-t border-line bg-surface/50 px-4 text-xs text-muted">
          <span className="shrink-0 tabular-nums">
            {placeCount} {placeCount === 1 ? "fence" : "fences"}
          </span>
          {(status || hidden || peekMode || privacyMode) && (
            <>
              <span aria-hidden="true" className="text-line">·</span>
              <span className="min-w-0 flex-1 truncate text-fg/85" aria-live="polite">
                {status || (hidden ? "Fences hidden" : peekMode ? "Peek active" : "Privacy blur active")}
              </span>
            </>
          )}
          {!(status || hidden || peekMode || privacyMode) && <span className="flex-1" />}
          {lastDeletedPlace && (
            <button
              type="button"
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-sm px-2 text-xs text-accent hover:bg-surface-2"
              onClick={() => useCanopy.getState().undoRemovePlace()}
            >
              <RotateCcw className="size-3" />
              Undo delete
            </button>
          )}
          {undoCount > 0 && (
            <button
              type="button"
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-sm px-2 text-xs text-accent hover:bg-surface-2"
              onClick={() => void useCanopy.getState().undo()}
            >
              <RotateCcw className="size-3" />
              Undo ({undoCount})
            </button>
          )}
        </footer>
      </div>

      <Inspector />

      {navMenu && (
        <ContextMenu
          x={navMenu.x}
          y={navMenu.y}
          onClose={() => setNavMenu(null)}
          items={
            [
              ...(navMenu.sectionId && navMenu.label
                ? [
                    { type: "item" as const, label: `Open ${navMenu.label}`, onSelect: () => setSection(navMenu.sectionId!) },
                    { type: "separator" as const },
                  ]
                : []),
              { type: "item", label: "Peek Over Apps", checked: peekMode, onSelect: () => useCanopy.getState().togglePeek() },
              { type: "item", label: "Privacy Mode", checked: privacyMode, onSelect: () => useCanopy.getState().togglePrivacy() },
              { type: "item", label: hidden ? "Show Fences" : "Hide Fences", checked: hidden, onSelect: () => useCanopy.getState().toggleHidden() },
              ...(isWindows
                ? [
                    { type: "separator" as const },
                    { type: "item" as const, label: "Keep in Tray", onSelect: () => void hideMainWindow() },
                    { type: "item" as const, label: "Quit Canopy", danger: true, onSelect: () => void quitApp() },
                  ]
                : []),
            ] as ContextMenuItem[]
          }
        />
      )}

      {!hasSeenTutorial && !confirm && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-bg/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="walkthrough-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between text-[11px] font-medium text-muted">
              <span>Quick Start · Step {walkStep + 1} of {WALKTHROUGH_STEPS.length}</span>
              <div className="flex gap-1">
                {WALKTHROUGH_STEPS.map((s, idx) => (
                  <span
                    key={s.title}
                    className={"h-1.5 rounded-full transition-all " + (idx === walkStep ? "w-5 bg-accent" : "w-1.5 bg-line")}
                  />
                ))}
              </div>
            </div>
            <h2 id="walkthrough-title" className="font-display text-2xl tracking-tight text-fg">
              {WALKTHROUGH_STEPS[walkStep].title}
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-muted">
              {WALKTHROUGH_STEPS[walkStep].body}
            </p>
            <div className="mt-5 flex items-center gap-2">
              <button
                type="button"
                className="h-9 rounded-full px-3 text-xs text-muted hover:bg-surface-2 hover:text-fg"
                onClick={() => {
                  useCanopy.getState().setHasSeenTutorial(true);
                  setWalkStep(0);
                }}
              >
                Skip
              </button>
              <div className="ml-auto flex items-center gap-2">
                {walkStep > 0 && (
                  <button
                    type="button"
                    className="h-9 rounded-full border border-line px-4 text-xs hover:bg-surface-2"
                    onClick={() => setWalkStep((s) => Math.max(0, s - 1))}
                  >
                    Back
                  </button>
                )}
                {walkStep < WALKTHROUGH_STEPS.length - 1 ? (
                  <button
                    type="button"
                    className="h-9 rounded-full bg-accent px-5 text-xs font-medium text-accent-ink hover:opacity-90"
                    onClick={() => setWalkStep((s) => s + 1)}
                  >
                    Next
                  </button>
                ) : (
                  <button
                    type="button"
                    className="h-9 rounded-full bg-accent px-5 text-xs font-medium text-accent-ink hover:opacity-90"
                    onClick={() => {
                      useCanopy.getState().setHasSeenTutorial(true);
                      setWalkStep(0);
                      setSection("guide");
                    }}
                  >
                    Get Started
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {confirm && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
        >
          <div ref={modalRef} className="w-full max-w-sm rounded-xl border border-line bg-surface p-5 shadow-2xl">
            <h2 id="confirm-title" className="font-display text-2xl tracking-tight">
              {confirm === "apply"
                ? copies > 0
                  ? `Move ${chosen.length - copies} and copy ${copies}?`
                  : `Move ${chosen.length} files?`
                : confirm === "import"
                  ? "Replace this workspace?"
                  : "Restore the sample workspace?"}
            </h2>
            <p className="mt-2 text-sm text-muted">
              {confirm === "apply"
                ? "You can undo this batch. Nothing is deleted."
                : confirm === "import"
                  ? "Your current layout will be replaced. Save a snapshot first if you want a backup."
                  : "Fences and sample files return to their defaults."}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="h-10 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                onClick={() => {
                  const store = useCanopy.getState();
                  if (confirm === "apply") void store.apply();
                  else if (confirm === "import") store.commitImport();
                  else store.reset();
                }}
              >
                {confirm === "apply" ? "Apply" : confirm === "import" ? "Replace" : "Restore"}
              </button>
              <button
                type="button"
                className="h-10 rounded-full border border-line px-4 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                onClick={() => useCanopy.getState().ask(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function NavGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="px-2.5 pb-1 text-[10px] font-medium tracking-wider text-muted uppercase">{title}</p>
      {children}
    </div>
  );
}

function NavItem({
  active,
  onClick,
  onContextMenu,
  icon,
  badge,
  title,
  dot,
  children,
}: {
  active: boolean;
  onClick: () => void;
  onContextMenu?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  icon: ReactNode;
  badge?: string;
  title?: string;
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-current={active ? "page" : undefined}
      className={
        (active ? "bg-surface-2 text-fg font-medium " : "text-muted hover:bg-surface-2/60 hover:text-fg ") +
        "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-accent"
      }
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      <span className={active ? "text-accent" : "text-muted"}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {dot && <span className="size-2 shrink-0 rounded-full bg-accent" aria-hidden="true" />}
      {badge && <span className="rounded-full bg-bg/80 px-1.5 py-0.5 text-[10px] tabular-nums text-muted">{badge}</span>}
    </button>
  );
}

function QuickToggle({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={label}
      className={
        (active ? "bg-accent text-accent-ink " : "border border-line bg-bg/70 text-muted hover:bg-surface-2 hover:text-fg ") +
        "flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[10px] font-medium focus-visible:outline-2 focus-visible:outline-accent"
      }
      onClick={onClick}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}
