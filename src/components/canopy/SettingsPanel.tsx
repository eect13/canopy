import { useEffect, useRef, useState } from "react";
import { Magnet, Plus, Star, Trash2 } from "lucide-react";
import { isRunningElevated, registerAutoStart, relaunchAsAdmin, runningInWindowsApp, setAdminStartupMode } from "@/lib/canopy/windows";
import { PEEK_HOTKEYS, useCanopy } from "@/lib/canopy/store";
import type { PeekHotkey, RecycleBinSortPos, SnapGridSize } from "@/lib/canopy/types";
import { DisplayArrangement } from "./DisplayArrangement";
import { Button, IconButton, Switch } from "./ui";

function DisplaySize({ display }: { display: { id: string; name: string; width: number; height: number } }) {
  const [width, setWidth] = useState(String(display.width));
  const [height, setHeight] = useState(String(display.height));

  useEffect(() => {
    setWidth(String(display.width));
    setHeight(String(display.height));
  }, [display.width, display.height]);

  const commit = () => useCanopy.getState().resizeDisplay(display.id, Number(width), Number(height));
  const onKey = (event: { key: string }) => {
    if (event.key === "Enter") commit();
  };
  return (
    <>
      <input
        aria-label={`${display.name} width`}
        value={width}
        onChange={(event) => setWidth(event.target.value)}
        onKeyDown={onKey}
        onBlur={commit}
        className="h-9 w-24 rounded-lg border border-line bg-bg px-2.5 text-xs"
      />
      <input
        aria-label={`${display.name} height`}
        value={height}
        onChange={(event) => setHeight(event.target.value)}
        onKeyDown={onKey}
        onBlur={commit}
        className="h-9 w-24 rounded-lg border border-line bg-bg px-2.5 text-xs"
      />
      <select
        aria-label={`${display.name} preset`}
        defaultValue=""
        onChange={(event) => {
          const [w, h] = event.target.value.split("x").map(Number);
          if (!w || !h) return;
          setWidth(String(w));
          setHeight(String(h));
          useCanopy.getState().resizeDisplay(display.id, w, h);
        }}
        className="h-9 rounded-lg border border-line bg-bg px-2.5 text-xs"
      >
        <option value="">Preset</option>
        <option value="1920x1080">Full HD 1080p (1920×1080)</option>
        <option value="2560x1440">QHD 2K (2560×1440)</option>
        <option value="3440x1440">Ultrawide 21:9 (3440×1440)</option>
        <option value="3840x1600">Ultrawide 38" (3840×1600)</option>
        <option value="3840x2160">4K UHD / TV (3840×2160)</option>
        <option value="5120x1440">Super Ultrawide 32:9 (5120×1440)</option>
        <option value="5120x2160">5K Ultrawide (5120×2160)</option>
        <option value="5120x2880">5K (5120×2880)</option>
        <option value="6016x3384">6K (6016×3384)</option>
        <option value="7680x2160">Dual 4K Super-Ultrawide (7680×2160)</option>
        <option value="7680x4320">8K UHD / TV (7680×4320)</option>
        <option value="1440x900">16:10 (1440×900)</option>
        <option value="1600x1200">4:3 (1600×1200)</option>
      </select>
      <Button
        className="h-9 px-3 text-xs"
        onClick={() => {
          if (runningInWindowsApp()) {
            void useCanopy.getState().detectWindowsMonitors();
            return;
          }
          const dpr = window.devicePixelRatio || 1;
          const w = Math.round((window.screen?.width || window.innerWidth) * dpr);
          const h = Math.round((window.screen?.height || window.innerHeight) * dpr);
          setWidth(String(w));
          setHeight(String(h));
          useCanopy.getState().resizeDisplay(display.id, w, h);
        }}
      >
        Detect
      </Button>
    </>
  );
}

export function SettingsPanel() {
  const displays = useCanopy((state) => state.displays);
  const displayId = useCanopy((state) => state.displayId);
  const snap = useCanopy((state) => state.snap);
  const snapGridSize = useCanopy((state) => state.snapGridSize);
  const lockLayout = useCanopy((state) => state.lockLayout);
  const performanceMode = useCanopy((state) => state.performanceMode);
  const doubleClickHide = useCanopy((state) => state.doubleClickHide);
  const singleClickOpen = useCanopy((state) => state.singleClickOpen);
  const doubleClickRollUp = useCanopy((state) => state.doubleClickRollUp);
  const hoverPeekRolledUp = useCanopy((state) => state.hoverPeekRolledUp);
  const recycleBinSortPos = useCanopy((state) => state.recycleBinSortPos);
  const startHidden = useCanopy((state) => state.startHidden);
  const autoStart = useCanopy((state) => state.autoStart);
  const preferAdminMode = useCanopy((state) => state.preferAdminMode);
  const minimizeToTray = useCanopy((state) => state.minimizeToTray);
  const desktopPanelsEnabled = useCanopy((state) => state.desktopPanelsEnabled);
  const hideWindowsDesktopIcons = useCanopy((state) => state.hideWindowsDesktopIcons);
  const hideDesktopDuplicateShortcuts = useCanopy((state) => state.hideDesktopDuplicateShortcuts);
  const showRecycleBin = useCanopy((state) => state.showRecycleBin);
  const searchWidget = useCanopy((state) => state.searchWidget);
  const keysOn = useCanopy((state) => state.keysOn);
  const peekHotkey = useCanopy((state) => state.peekHotkey);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [elevated, setElevated] = useState<boolean | null>(null);
  const confirmDeleteRef = useRef<HTMLDivElement>(null);
  const isWindows = runningInWindowsApp();

  useEffect(() => {
    if (pendingDelete) {
      confirmDeleteRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [pendingDelete]);

  useEffect(() => {
    if (!isWindows) return;
    let cancel = false;
    void isRunningElevated().then((res) => {
      if (!cancel) setElevated(res);
    });
    return () => {
      cancel = true;
    };
  }, [isWindows]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-6">
      <header>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">Settings</h1>
        <p className="mt-1 text-sm text-muted">
          Windows integration, behavior, and display layout.
        </p>
      </header>

      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Windows Integration</h2>
        <div className="mt-3 grid gap-1.5">
          <Switch
            checked={autoStart}
            label="Start Canopy with Windows"
            onClick={() => {
              const next = !autoStart;
              useCanopy.getState().setAutoStart(next);
              void registerAutoStart(next, preferAdminMode).then(
                (message) => useCanopy.setState({ status: message }),
                (err: unknown) => useCanopy.setState({ status: err instanceof Error ? err.message : "Could not change Windows startup." }),
              );
            }}
          />
          <Switch
            checked={preferAdminMode}
            label="Administrator mode"
            description="Bypass UAC prompts when modifying Public Desktop shortcuts."
            onClick={() => {
              const next = !preferAdminMode;
              useCanopy.getState().setPreferAdminMode(next);
              if (isWindows) {
                void setAdminStartupMode(next, autoStart).then(
                  (msg) => useCanopy.setState({ status: msg }),
                  (err: unknown) => {
                    useCanopy.getState().setPreferAdminMode(!next);
                    useCanopy.setState({ status: err instanceof Error ? err.message : "Could not change Administrator mode." });
                  },
                );
              }
            }}
          />
          <Switch
            checked={desktopPanelsEnabled}
            label="Live desktop fences"
            description="Render fence widgets directly on your Windows wallpaper."
            onClick={() => useCanopy.getState().setDesktopPanelsEnabled(!desktopPanelsEnabled)}
          />
          <Switch
            checked={hideWindowsDesktopIcons}
            label="Hide native Windows desktop icons"
            description="Automatically restored when turned off or when quitting Canopy."
            onClick={() => void useCanopy.getState().setHideWindowsDesktopIcons(!hideWindowsDesktopIcons)}
          />
          <Switch
            checked={showRecycleBin}
            label="Show Recycle Bin"
            description="Visible on Desktop or inside an App Fence."
            onClick={() => useCanopy.getState().setShowRecycleBin(!showRecycleBin)}
          />
          <Switch
            checked={hideDesktopDuplicateShortcuts}
            label="Hide duplicate Desktop shortcuts"
            description="Hide Desktop shortcuts that already exist in an App Fence."
            onClick={() => useCanopy.getState().setHideDesktopDuplicateShortcuts(!hideDesktopDuplicateShortcuts)}
          />
          <Switch
            checked={minimizeToTray}
            label="Minimize Manager to tray on close"
            description="Clicking X keeps desktop fences running in the background."
            onClick={() => useCanopy.getState().setMinimizeToTray(!minimizeToTray)}
          />
          {isWindows && (
            <div className="flex flex-col gap-2 pt-2">
              {elevated !== null && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex w-fit items-center gap-2 rounded-full border border-line bg-bg px-3 py-1 text-[11px]">
                    <span className={"size-2 rounded-full " + (elevated ? "bg-accent" : "bg-muted")} />
                    <span>
                      {elevated
                        ? "Running as Administrator · UAC bypassed for Public Desktop"
                        : "Running in Normal mode · Explorer drag-and-drop enabled"}
                    </span>
                  </div>
                  {preferAdminMode !== elevated && (
                    <Button
                      className="h-7 px-3 text-[11px]"
                      onClick={() =>
                        void relaunchAsAdmin(preferAdminMode).catch((err: unknown) => {
                          useCanopy.setState({ status: err instanceof Error ? err.message : "Could not relaunch Canopy." });
                        })
                      }
                    >
                      {preferAdminMode ? "Relaunch as Administrator" : "Switch to Normal Mode"}
                    </Button>
                  )}
                </div>
              )}
              <p className="text-[11px] text-muted">
                Normal mode keeps File Explorer drag-and-drop working and prompts UAC only when editing protected Public Desktop items. Enable Administrator mode above to bypass UAC prompts via Task Scheduler.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button className="h-9 px-3.5 text-xs" onClick={() => void useCanopy.getState().bootstrapWindowsDesktop(true)}>
                  Rebuild Fences from Real Desktop
                </Button>
                <Button className="h-9 px-3.5 text-xs" onClick={() => void useCanopy.getState().rescanDesktopShortcuts()}>
                  Import New Desktop Shortcuts
                </Button>
              </div>
            </div>
          )}
          {!isWindows && (
            <p className="pt-1 text-xs text-muted">
              Desktop overlay windows, startup registration, and system tray behavior activate when Canopy runs as the native Windows app.
            </p>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Performance</h2>
        <div className="mt-3">
          <Switch
            checked={performanceMode}
            label="Low-resource mode"
            description="Disables GPU backdrop blur, UI transitions, and background Recycle Bin polling."
            onClick={() => useCanopy.getState().setPerformanceMode(!performanceMode)}
          />
        </div>
      </section>

      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Behavior &amp; Shortcuts</h2>
        <div className="mt-3 grid gap-1.5">
          <Switch checked={startHidden} label="Hide fences on open" onClick={() => useCanopy.getState().setStartHidden(!startHidden)} />
          <Switch
            checked={lockLayout}
            label="Lock fence positions"
            description="Prevents accidental dragging or resizing."
            onClick={() => useCanopy.getState().toggleLockLayout()}
          />
          <Switch checked={doubleClickHide} label="Double-click empty desktop to Quick Hide fences" onClick={() => useCanopy.getState().setDoubleClickHide(!doubleClickHide)} />
          <Switch
            checked={singleClickOpen}
            label="Single-click to open items"
            description="Open apps and files with one click instead of double-click."
            onClick={() => useCanopy.getState().setSingleClickOpen(!singleClickOpen)}
          />
          <Switch checked={doubleClickRollUp} label="Double-click fence title bar to roll up" onClick={() => useCanopy.getState().setDoubleClickRollUp(!doubleClickRollUp)} />
          <Switch checked={hoverPeekRolledUp} label="Hover over rolled-up fences to peek inside" onClick={() => useCanopy.getState().setHoverPeekRolledUp(!hoverPeekRolledUp)} />
          <Switch checked={searchWidget} label="Show floating search bar on Desktop Preview" onClick={() => useCanopy.getState().setSearchWidget(!searchWidget)} />
          <Switch
            checked={keysOn}
            label="Keyboard shortcuts"
            description="Single-key Manager shortcuts (A, N, P, H, O, K, 1–9)."
            onClick={() => useCanopy.getState().setKeysOn(!keysOn)}
          />
          <div className="flex min-h-11 items-center justify-between gap-3 pt-1">
            <div>
              <span className="text-sm">Recycle Bin sort position</span>
              <p className="text-xs text-muted">Where Recycle Bin stays when sorting an App Fence.</p>
            </div>
            <select
              aria-label="Recycle Bin sort position"
              value={recycleBinSortPos}
              onChange={(event) => useCanopy.getState().setRecycleBinSortPos(event.target.value as RecycleBinSortPos)}
              className="h-9 rounded-lg border border-line bg-bg px-3 text-xs"
            >
              <option value="first">Pin first</option>
              <option value="last">Pin last</option>
              <option value="normal">Sort with apps</option>
            </select>
          </div>
          {keysOn && (
            <ul className="mt-1 grid gap-1 rounded-lg border border-line bg-bg/60 px-3.5 py-2.5 text-xs text-muted sm:grid-cols-2">
              <li>A — new app fence</li>
              <li>N — new folder fence</li>
              <li>P — new pinboard</li>
              <li>H — hide or show fences</li>
              <li>O — open Auto-Sort</li>
              <li>K — toggle Peek over apps</li>
              <li>1–9 — switch page</li>
            </ul>
          )}
          <div className="flex min-h-11 items-center justify-between gap-3 pt-1">
            <div>
              <span className="text-sm">Global Peek hotkey</span>
              <p className="text-xs text-muted">Bring fences above open apps from anywhere on Windows.</p>
            </div>
            <select
              aria-label="Global Peek hotkey"
              value={peekHotkey}
              onChange={(event) => void useCanopy.getState().setPeekHotkey(event.target.value as PeekHotkey)}
              className="h-9 rounded-lg border border-line bg-bg px-3 text-xs"
            >
              {PEEK_HOTKEYS.map((combo) => (
                <option key={combo} value={combo}>
                  {combo === "Off" ? "Disabled" : combo}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-h-11 items-center justify-between gap-3 pt-1">
            <span className="text-sm">Snap fences &amp; smart edge alignment</span>
            <div className="flex items-center gap-2">
              <select
                aria-label="Snap grid size"
                value={String(snapGridSize)}
                disabled={!snap}
                onChange={(event) => useCanopy.getState().setSnapGridSize(Number(event.target.value) as SnapGridSize)}
                className="h-9 rounded-lg border border-line bg-bg px-2.5 text-xs disabled:opacity-45"
              >
                <option value="8">8px (Fine)</option>
                <option value="16">16px (Balanced)</option>
                <option value="24">24px (Coarse)</option>
              </select>
              <Button className="h-9 rounded-lg px-3.5 text-xs" onClick={() => useCanopy.getState().toggleSnap()} aria-pressed={snap}>
                <Magnet className="size-3.5" />
                {snap ? "Snap" : "Free"}
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Displays &amp; Multi-Monitor Layout</h2>
            <p className="mt-1 text-xs text-muted">Configure your screen size, add extra monitors, or drag screens to match your desk.</p>
          </div>
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-bg px-3 text-xs hover:bg-surface-2"
            onClick={() => useCanopy.getState().addDisplay()}
          >
            <Plus className="size-3.5" />
            Add Display
          </button>
        </div>

        <div className="mt-4">
          <DisplayArrangement />
        </div>

        <ul className="mt-4 grid gap-2.5">
          {displays.map((display, idx) => {
            const active = display.id === displayId;
            return (
              <li
                key={display.id}
                className={
                  (active ? "border-accent/60 bg-bg/80 " : "border-line bg-bg/50 ") +
                  "grid gap-2.5 rounded-xl border p-3"
                }
              >
                <div className="flex items-center gap-2">
                  <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-2 text-xs font-semibold text-fg">
                    {idx + 1}
                  </span>
                  <input
                    aria-label={`${display.name} name`}
                    value={display.name}
                    onChange={(event) => useCanopy.getState().renameDisplay(display.id, event.target.value)}
                    onFocus={() => useCanopy.getState().setDisplay(display.id)}
                    className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-xs"
                  />
                  <button
                    type="button"
                    aria-pressed={display.primary === true}
                    onClick={() => useCanopy.getState().setPrimaryDisplay(display.id)}
                    className={
                      (display.primary
                        ? "bg-accent/15 text-accent border-accent/40 "
                        : "border-line bg-bg text-muted hover:text-fg ") +
                      "inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs"
                    }
                  >
                    <Star className={"size-3 " + (display.primary ? "fill-current" : "")} />
                    {display.primary ? "Primary" : "Set Primary"}
                  </button>
                  <IconButton aria-label={`Delete ${display.name}`} className="size-9 bg-bg" disabled={displays.length < 2} onClick={() => setPendingDelete(display.id)}>
                    <Trash2 className="size-3.5" />
                  </IconButton>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <DisplaySize display={display} />
                  {displays.length > 1 && (
                    <span className="ml-auto text-[11px] text-muted">
                      Origin ({display.x ?? 0}, {display.y ?? 0})
                    </span>
                  )}
                </div>
                {pendingDelete === display.id && (() => {
                  const s = useCanopy.getState();
                  const curPage = s.pages.find((p) => p.id === s.pageId) ?? s.pages[0];
                  const count = (curPage?.places ?? []).filter((p) => p.displayId === display.id).length;
                  return (
                    <div ref={confirmDeleteRef} className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs text-muted">
                        {count === 0
                          ? `Delete ${display.name}?`
                          : `Move ${count} ${count === 1 ? "fence" : "fences"} to another display, then delete?`}
                      </span>
                      <Button
                        tone="danger"
                        className="h-8 text-xs"
                        onClick={() => {
                          useCanopy.getState().removeDisplay(display.id);
                          setPendingDelete(null);
                        }}
                      >
                        Delete
                      </Button>
                      <Button className="h-8 text-xs" onClick={() => setPendingDelete(null)}>
                        Cancel
                      </Button>
                    </div>
                  );
                })()}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-5">
        <div>
          <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Reset Workspace</h2>
          <p className="mt-1 text-xs text-muted">Restore the default sample folders, fences, and sorting rules.</p>
        </div>
        <Button className="h-9 px-4 text-xs" onClick={() => useCanopy.getState().ask("reset")}>
          Restore Sample Workspace
        </Button>
      </section>
    </div>
  );
}
