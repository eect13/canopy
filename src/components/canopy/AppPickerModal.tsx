import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, FolderSearch, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { APP_COLOR_KEYS, APP_COLORS, APP_GLYPHS, APP_PRESETS, guessAppStyle } from "@/lib/canopy/appsCatalog";
import { isRecycleBinTarget, useRecycleBinInfo } from "@/lib/canopy/recycleBin";
import { useCanopy } from "@/lib/canopy/store";
import type { AppColor, AppGlyph, InstalledApp } from "@/lib/canopy/types";
import { listInstalledApps, pickAppFile, pickAppFiles, runningInWindowsApp } from "@/lib/canopy/windows";
import { AppGlyphIcon, AppIconTile } from "./AppIconTile";

type PickerTab = "installed" | "tools" | "custom";

function SelectAllBar({
  total,
  selected,
  onToggleAll,
  onClear,
}: {
  total: number;
  selected: number;
  onToggleAll: () => void;
  onClear: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const all = total > 0 && selected === total;
  const some = selected > 0 && selected < total;

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);

  if (total === 0) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/80 bg-bg/50 px-3 py-2 text-xs">
      <label className="inline-flex cursor-pointer items-center gap-2 select-none">
        <input
          ref={ref}
          type="checkbox"
          aria-label="Select all visible apps"
          checked={all}
          onChange={onToggleAll}
          className="size-3.5 accent-accent"
        />
        <span className="font-medium text-fg">Select all ({total})</span>
      </label>
      <div className="flex items-center gap-2">
        <span className="text-muted">
          {selected} of {total} in fence
        </span>
        {selected > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="rounded-md border border-line px-2 py-0.5 text-[11px] text-muted hover:bg-surface-2 hover:text-fg"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

export function AppPickerModal({ placeId, onClose }: { placeId: string; onClose: () => void }) {
  const place = useCanopy((state) => state.pages.flatMap((p) => p.places).find((p) => p.id === placeId));
  const currentApps = useMemo(() => place?.apps ?? [], [place?.apps]);
  const isWindows = runningInWindowsApp();
  const binInfo = useRecycleBinInfo();
  const [tab, setTab] = useState<PickerTab>(() => (isWindows ? "installed" : "tools"));
  const [category, setCategory] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [installed, setInstalled] = useState<InstalledApp[]>([]);
  const [loadingInstalled, setLoadingInstalled] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customTarget, setCustomTarget] = useState("");
  const [customGlyph, setCustomGlyph] = useState<AppGlyph>("sparkles");
  const [customColor, setCustomColor] = useState<AppColor>("lime");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const scanInstalled = useCallback(() => {
    if (!isWindows) return;
    setLoadingInstalled(true);
    void listInstalledApps()
      .then((rows) => {
        setInstalled(rows);
        setHasScanned(true);
      })
      .finally(() => {
        setLoadingInstalled(false);
      });
  }, [isWindows]);

  useEffect(() => {
    if (tab !== "installed" || !isWindows || hasScanned) return;
    scanInstalled();
  }, [tab, isWindows, hasScanned, scanInstalled]);

  const query = search.trim().toLowerCase();

  const shownTools = useMemo(() => {
    return APP_PRESETS.filter((p) => {
      if (category !== "all" && p.category !== category) return false;
      if (!query) return true;
      return `${p.name} ${p.category} ${p.target}`.toLowerCase().includes(query);
    });
  }, [category, query]);

  const shownInstalled = useMemo(() => {
    return installed.filter((a) => {
      if (category === "Desktop" && a.category !== "Desktop") return false;
      if (category === "Start Menu" && a.category === "Desktop") return false;
      if (!query) return true;
      return `${a.name} ${a.category}`.toLowerCase().includes(query);
    });
  }, [installed, category, query]);

  function findExisting(name: string, target: string) {
    const isBin = isRecycleBinTarget(target);
    return currentApps.find(
      (a) =>
        (isBin && isRecycleBinTarget(a.target)) ||
        (a.name.toLowerCase() === name.toLowerCase() && a.target.toLowerCase() === target.toLowerCase()),
    );
  }

  function toggleOne(name: string, target: string, glyph: AppGlyph, color: AppColor) {
    const existing = findExisting(name, target);
    if (existing) useCanopy.getState().removeAppFromPlace(placeId, existing.id);
    else useCanopy.getState().batchAddAppsToPlace(placeId, [{ name, target, glyph, color }]);
  }

  const toolMatches = shownTools.map((p) => ({ item: p, existing: findExisting(p.name, p.target) }));
  const toolsSelectedCount = toolMatches.filter((m) => !!m.existing).length;

  function toggleAllTools() {
    if (toolsSelectedCount === toolMatches.length && toolMatches.length > 0) {
      useCanopy.getState().batchRemoveAppsFromPlace(
        placeId,
        toolMatches.flatMap((m) => (m.existing ? [m.existing.id] : [])),
      );
      return;
    }
    const missing = toolMatches
      .filter((m) => !m.existing)
      .map((m) => ({ name: m.item.name, target: m.item.target, glyph: m.item.glyph, color: m.item.color }));
    useCanopy.getState().batchAddAppsToPlace(placeId, missing);
  }

  function clearVisibleTools() {
    useCanopy.getState().batchRemoveAppsFromPlace(
      placeId,
      toolMatches.flatMap((m) => (m.existing ? [m.existing.id] : [])),
    );
  }

  const installedMatches = shownInstalled.map((app) => ({
    app,
    style: guessAppStyle(app.name, app.target),
    existing: findExisting(app.name, app.target),
  }));
  const installedSelectedCount = installedMatches.filter((m) => !!m.existing).length;

  function toggleAllInstalled() {
    if (installedSelectedCount === installedMatches.length && installedMatches.length > 0) {
      useCanopy.getState().batchRemoveAppsFromPlace(
        placeId,
        installedMatches.flatMap((m) => (m.existing ? [m.existing.id] : [])),
      );
      return;
    }
    const missing = installedMatches
      .filter((m) => !m.existing)
      .map((m) => ({ name: m.app.name, target: m.app.target, glyph: m.style.glyph, color: m.style.color }));
    useCanopy.getState().batchAddAppsToPlace(placeId, missing);
  }

  function clearVisibleInstalled() {
    useCanopy.getState().batchRemoveAppsFromPlace(
      placeId,
      installedMatches.flatMap((m) => (m.existing ? [m.existing.id] : [])),
    );
  }

  async function browseMultiExe() {
    const picked = await pickAppFiles();
    if (picked.length === 0) return;
    useCanopy.getState().batchAddAppsToPlace(
      placeId,
      picked.map((item) => {
        const style = guessAppStyle(item.name, item.target);
        return { name: item.name, target: item.target, glyph: style.glyph, color: style.color };
      }),
    );
  }

  async function browseCustomExe() {
    const picked = await pickAppFile();
    if (!picked) return;
    const style = guessAppStyle(picked.name, picked.target);
    setCustomTarget(picked.target);
    if (!customName.trim()) setCustomName(picked.name);
    setCustomGlyph(style.glyph);
    setCustomColor(style.color);
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[70] grid place-items-center bg-bg/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-picker-title"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[min(39rem,90dvh)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 id="app-picker-title" className="truncate font-display text-xl tracking-tight text-fg">
              Insert Apps into {place?.title ?? "Apps"}
            </h2>
            <p className="text-xs text-muted">Click any item to toggle it, or use Select all for filtered results.</p>
          </div>
          <button
            type="button"
            aria-label="Close app picker"
            onClick={onClose}
            className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-2.5">
          <div className="flex gap-1" role="tablist" aria-label="App sources">
            {(
              [
                ["installed", "Installed on PC"],
                ["tools", "Windows Tools"],
                ["custom", "Custom App"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  setCategory("all");
                }}
                className={
                  (tab === id ? "bg-fg text-bg " : "border border-line bg-bg text-muted hover:text-fg ") +
                  "h-8 rounded-full px-3 text-xs font-medium"
                }
              >
                {label}
              </button>
            ))}
          </div>
          {tab !== "custom" && (
            <label className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 size-3.5 text-muted" />
              <input
                aria-label="Search apps"
                value={search}
                placeholder="Filter…"
                onChange={(event) => setSearch(event.target.value)}
                className="h-8 w-40 rounded-full border border-line bg-bg pr-3 pl-8 text-xs outline-none focus-visible:border-accent"
              />
            </label>
          )}
        </div>

        <div className="canopy-scroll min-h-0 flex-1 overflow-auto p-5">
          {tab === "installed" && (
            <div className="flex flex-col gap-3">
              {isWindows ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1" role="group" aria-label="Source filter">
                      {(["all", "Desktop", "Start Menu"] as const).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          aria-pressed={category === cat}
                          onClick={() => setCategory(cat)}
                          className={
                            (category === cat
                              ? "border-accent/60 bg-accent/15 text-accent "
                              : "border-line bg-bg text-muted hover:text-fg ") +
                            "h-7 rounded-full border px-2.5 text-[11px] font-medium"
                          }
                        >
                          {cat === "all" ? "All" : cat}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={scanInstalled}
                        disabled={loadingInstalled}
                        title="Refresh installed apps"
                        aria-label="Refresh installed apps"
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-bg px-2.5 text-xs text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-50"
                      >
                        <RefreshCw className={"size-3.5 " + (loadingInstalled ? "animate-spin" : "")} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void browseMultiExe()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-bg px-3 text-xs hover:bg-surface-2"
                      >
                        <FolderSearch className="size-3.5 text-accent" />
                        Browse .exe / .lnk…
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-muted">Scanned from Windows Start Menu, your Desktop, and Public Desktop.</p>
                  {loadingInstalled ? (
                    <p className="py-6 text-center text-sm text-muted">Scanning installed apps…</p>
                  ) : installedMatches.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted">No matching shortcuts found.</p>
                  ) : (
                    <>
                      <SelectAllBar
                        total={installedMatches.length}
                        selected={installedSelectedCount}
                        onToggleAll={toggleAllInstalled}
                        onClear={clearVisibleInstalled}
                      />
                      <ul className="grid gap-1.5 sm:grid-cols-2">
                        {installedMatches.map(({ app, style, existing }) => {
                          const added = !!existing;
                          return (
                            <li key={app.target}>
                              <button
                                type="button"
                                aria-pressed={added}
                                onClick={() => toggleOne(app.name, app.target, style.glyph, style.color)}
                                className={
                                  "flex w-full items-center gap-2.5 rounded-xl border p-2 text-left transition-colors " +
                                  (added ? "border-accent bg-accent/10" : "border-line bg-bg/50 hover:bg-surface-2")
                                }
                              >
                                <AppIconTile glyph={style.glyph} color={style.color} target={app.target} size="small" />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-medium">{app.name}</p>
                                  <p className="truncate text-[10px] text-muted">{app.category}</p>
                                </div>
                                {added && <Check className="size-4 shrink-0 text-accent" />}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )}
                </>
              ) : (
                <div className="rounded-xl border border-dashed border-line bg-bg/50 p-6 text-center">
                  <p className="text-sm font-medium">Windows Start Menu &amp; Desktop Scan</p>
                  <p className="mt-1 text-xs text-muted">
                    When Canopy runs as the native Windows app, this tab scans your Start Menu, Desktop, and Public Desktop and lets you multi-select any .exe or .lnk files.
                  </p>
                  <div className="mt-4 flex justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setTab("tools");
                        setCategory("all");
                      }}
                      className="h-9 rounded-full bg-accent px-4 text-xs font-medium text-accent-ink"
                    >
                      Open Windows Tools
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab("custom")}
                      className="h-9 rounded-full border border-line bg-surface px-4 text-xs"
                    >
                      Add Custom App
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "tools" && (
            <div className="flex flex-col">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1" role="group" aria-label="Windows tool category">
                  {(["all", "System", "Utilities"] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={category === cat}
                      onClick={() => setCategory(cat)}
                      className={
                        (category === cat
                          ? "border-accent/60 bg-accent/15 text-accent "
                          : "border-line bg-bg text-muted hover:text-fg ") +
                        "h-7 rounded-full border px-2.5 text-[11px] font-medium"
                      }
                    >
                      {cat === "all" ? "All" : cat}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-muted">Built-in Windows programs only</span>
              </div>

              <SelectAllBar
                total={toolMatches.length}
                selected={toolsSelectedCount}
                onToggleAll={toggleAllTools}
                onClear={clearVisibleTools}
              />

              {toolMatches.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted">No matching Windows tools.</p>
              ) : (
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {toolMatches.map(({ item: preset, existing }) => {
                    const added = !!existing;
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        aria-pressed={added}
                        onClick={() => toggleOne(preset.name, preset.target, preset.glyph, preset.color)}
                        className={
                          "relative flex flex-col items-center gap-2 rounded-xl border p-3 text-center transition-colors " +
                          (added ? "border-accent bg-accent/10" : "border-line bg-bg/50 hover:bg-surface-2")
                        }
                      >
                        {added && (
                          <span className="absolute top-1.5 right-1.5 grid size-4.5 place-items-center rounded-full bg-accent text-accent-ink">
                            <Check className="size-3" />
                          </span>
                        )}
                        {isRecycleBinTarget(preset.target) ? (
                          binInfo.icon ? (
                            <img src={binInfo.icon} alt="" draggable={false} className="size-11 shrink-0 object-contain select-none" />
                          ) : (
                            <span className="grid size-11 shrink-0 place-items-center text-fg/80 drop-shadow">
                              <Trash2 className="size-9" strokeWidth={1.5} />
                            </span>
                          )
                        ) : (
                          <AppIconTile glyph={preset.glyph} color={preset.color} target={preset.target} size="medium" />
                        )}
                        <span className="w-full truncate text-xs font-medium">{preset.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === "custom" && (
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                const name = customName.trim();
                const target = customTarget.trim();
                if (!name) return;
                useCanopy.getState().batchAddAppsToPlace(placeId, [
                  {
                    name,
                    target: target || "explorer.exe",
                    glyph: customGlyph,
                    color: customColor,
                  },
                ]);
                setCustomName("");
                setCustomTarget("");
              }}
            >
              <div className="flex items-center gap-3 rounded-xl border border-line bg-bg/50 p-3">
                <AppIconTile glyph={customGlyph} color={customColor} target={customTarget} size="large" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{customName.trim() || "App Name"}</p>
                  <p className="truncate text-xs text-muted">{customTarget.trim() || "C:\\Path\\To\\App.exe or https://..."}</p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-xs text-muted">
                  App Name
                  <input
                    required
                    value={customName}
                    placeholder="e.g. Blender"
                    onChange={(event) => setCustomName(event.target.value)}
                    className="h-9 rounded-lg border border-line bg-bg px-3 text-sm text-fg outline-none focus-visible:border-accent"
                  />
                </label>
                <label className="grid gap-1 text-xs text-muted">
                  Path or URL
                  <div className="flex gap-1.5">
                    <input
                      value={customTarget}
                      placeholder="https://... or C:\Program Files\..."
                      onChange={(event) => setCustomTarget(event.target.value)}
                      className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-sm text-fg outline-none focus-visible:border-accent"
                    />
                    {isWindows && (
                      <button
                        type="button"
                        onClick={() => void browseCustomExe()}
                        className="h-9 shrink-0 rounded-lg border border-line bg-bg px-2.5 text-xs text-fg hover:bg-surface-2"
                      >
                        Browse…
                      </button>
                    )}
                  </div>
                </label>
              </div>

              <div className="grid gap-1.5">
                <span className="text-xs text-muted">Icon</span>
                <div className="grid grid-cols-8 gap-1.5">
                  {APP_GLYPHS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      aria-label={item.label}
                      onClick={() => setCustomGlyph(item.id)}
                      className={
                        "grid h-9 place-items-center rounded-lg border " +
                        (customGlyph === item.id ? "border-accent bg-accent/15 text-accent" : "border-line bg-bg text-muted hover:text-fg")
                      }
                    >
                      <AppGlyphIcon glyph={item.id} className="size-4" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-1.5">
                <span className="text-xs text-muted">Color</span>
                <div className="flex flex-wrap gap-2">
                  {APP_COLOR_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      title={APP_COLORS[key].label}
                      aria-label={APP_COLORS[key].label}
                      onClick={() => setCustomColor(key)}
                      className={"size-7 rounded-full border " + (customColor === key ? "scale-110 border-fg ring-2 ring-fg/60" : "border-white/25")}
                      style={{ background: APP_COLORS[key].bg }}
                    />
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={!customName.trim()}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-accent px-5 text-sm font-medium text-accent-ink disabled:opacity-40"
              >
                <Plus className="size-4" />
                Insert App
              </button>
            </form>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-line bg-bg/50 px-5 py-2.5 text-xs text-muted">
          <span>{currentApps.length} {currentApps.length === 1 ? "app" : "apps"} in this fence</span>
          <button type="button" onClick={onClose} className="h-8 rounded-full border border-line bg-surface px-4 text-xs text-fg hover:bg-surface-2">
            Done
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
