import { useRef, useState } from "react";
import { Copy, Eye, FolderOpen, FolderPlus, LayoutGrid, Monitor, Pin, Plus, Search, Smartphone, Trash2 } from "lucide-react";
import { isDiskPath } from "@/lib/canopy/paths";
import { useCanopy } from "@/lib/canopy/store";
import { TINTS, tintOf } from "@/lib/canopy/tints";
import { nodeById } from "@/lib/canopy/vfs";
import { pickFolder, runningInWindowsApp } from "@/lib/canopy/windows";
import { AppIconTile } from "./AppIconTile";
import { AppPickerModal } from "./AppPickerModal";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { DisplaySwitcher } from "./DisplaySwitcher";

function FenceTitleInput({ id, title }: { id: string; title: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelledRef = useRef(false);
  const commit = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    const input = inputRef.current;
    if (!input) return;
    const trimmed = input.value.trim();
    if (!trimmed) {
      input.value = title;
      return;
    }
    if (trimmed !== title) useCanopy.getState().updatePlace(id, { title: trimmed });
  };
  return (
    <input
      key={`${id}:${title}`}
      ref={inputRef}
      aria-label={`${title} title`}
      defaultValue={title}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          cancelledRef.current = false;
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          cancelledRef.current = true;
          event.currentTarget.value = title;
          event.currentTarget.blur();
        }
      }}
      onBlur={commit}
      className="min-w-0 flex-1 bg-transparent text-base font-medium outline-none focus-visible:underline"
    />
  );
}

export function PanelsView({ onOpenPreview }: { onOpenPreview: () => void }) {
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const displays = useCanopy((state) => state.displays);
  const displayId = useCanopy((state) => state.displayId);
  const nodes = useCanopy((state) => state.nodes);
  const desktopPanelsEnabled = useCanopy((state) => state.desktopPanelsEnabled);
  const hideWindowsDesktopIcons = useCanopy((state) => state.hideWindowsDesktopIcons);
  const customTintColor = useCanopy((state) => state.appearance.customTintColor);
  const page = pages.find((p) => p.id === pageId) ?? pages[0];
  const places = page ? page.places.filter((p) => p.displayId === displayId) : [];
  const [filter, setFilter] = useState("");
  const [newTabFor, setNewTabFor] = useState<string | null>(null);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [tabTitle, setTabTitle] = useState("");
  const [tabLocation, setTabLocation] = useState("");
  const [tabKind, setTabKind] = useState<"portal" | "apps" | "shelf">("portal");
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; placeId: string } | null>(null);
  const [pageMenu, setPageMenu] = useState<{ x: number; y: number; id: string; name: string } | null>(null);
  const isWindows = runningInWindowsApp();

  const shown = filter.trim()
    ? places.filter((p) => `${p.title} ${p.location}`.toLowerCase().includes(filter.trim().toLowerCase()))
    : places;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">Fences</h1>
          <p className="mt-1 text-sm text-muted">
            Manage folder fences, app groups, and pinboards.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            onClick={() => useCanopy.getState().addPlace("apps")}
          >
            <Smartphone className="size-4" />
            App Fence
          </button>
          <button
            type="button"
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
            onClick={() => useCanopy.getState().addPlace("portal")}
          >
            <FolderPlus className="size-4 text-accent" />
            Folder Fence
          </button>
          <button
            type="button"
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
            onClick={() => useCanopy.getState().addPlace("shelf")}
          >
            <Pin className="size-4 text-accent" />
            Pinboard
          </button>
          <button
            type="button"
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
            onClick={() => useCanopy.getState().addTabbedPlace()}
          >
            <LayoutGrid className="size-4 text-accent" />
            Tabbed Group
          </button>
        </div>
      </header>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3">
        <nav className="flex flex-wrap items-center gap-1.5" aria-label="Desktop pages">
          {pages.map((p) => (
            <button
              key={p.id}
              type="button"
              className={
                (p.id === pageId
                  ? "bg-surface-2 text-fg ring-1 ring-white/15 "
                  : "border border-line text-muted hover:bg-surface-2/60 hover:text-fg ") +
                "h-8 rounded-full px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent"
              }
              onClick={() => useCanopy.getState().setPage(p.id)}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setCardMenu(null);
                setPageMenu({ x: event.clientX, y: event.clientY, id: p.id, name: p.name });
              }}
            >
              {p.name}
            </button>
          ))}
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-line px-2.5 text-xs text-muted hover:bg-surface-2 hover:text-fg"
            onClick={() => useCanopy.getState().addPage()}
          >
            <Plus className="size-3.5" />
            Page
          </button>
        </nav>

        <div className="flex items-center gap-2">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 size-3.5 text-muted" />
            <input
              aria-label="Filter fences"
              value={filter}
              placeholder="Filter fences…"
              onChange={(event) => setFilter(event.target.value)}
              className="h-8 w-44 rounded-full border border-line bg-bg pr-3 pl-8 text-xs outline-none focus-visible:border-accent"
            />
          </label>
          {isWindows && (
            <button
              type="button"
              className="h-8 rounded-full border border-line bg-bg px-3 text-xs hover:bg-surface-2"
              onClick={() => void useCanopy.getState().rescanDesktopShortcuts()}
            >
              Re-scan Desktop
            </button>
          )}
        </div>
        <div className="w-full border-t border-line/60 pt-2.5">
          <DisplaySwitcher />
        </div>
      </section>

      {isWindows && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface/60 px-4 py-3">
          <div>
            <p className="text-sm font-medium">Live Windows Desktop Fences</p>
            <p className="text-xs text-muted">
              {desktopPanelsEnabled
                ? "Your fences are live directly on your real Windows desktop. Drag title bars to move, corners to resize, and drop real files onto them."
                : "Live desktop widgets are paused. Launch them to place your fences directly on your Windows wallpaper."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={hideWindowsDesktopIcons}
              className={
                (hideWindowsDesktopIcons ? "border-accent/50 bg-accent/15 text-accent " : "border-line bg-bg text-fg ") +
                "h-9 rounded-full border px-3.5 text-xs font-medium hover:bg-surface-2"
              }
              onClick={() => void useCanopy.getState().setHideWindowsDesktopIcons(!hideWindowsDesktopIcons)}
            >
              {hideWindowsDesktopIcons ? "Windows Icons Hidden" : "Hide Windows Icons"}
            </button>
            <button
              type="button"
              className="h-9 rounded-full border border-line bg-bg px-3.5 text-xs hover:bg-surface-2"
              onClick={() => void useCanopy.getState().syncWindowsOverlay()}
            >
              Sync Now
            </button>
            <button
              type="button"
              className={
                (desktopPanelsEnabled ? "bg-accent text-accent-ink " : "border border-line bg-bg text-fg ") +
                "h-9 rounded-full px-3.5 text-xs font-medium"
              }
              onClick={() => useCanopy.getState().setDesktopPanelsEnabled(!desktopPanelsEnabled)}
            >
              {desktopPanelsEnabled ? "Live on Desktop" : "Launch Widgets"}
            </button>
          </div>
        </section>
      )}

      {shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-surface/40 px-6 py-12 text-center">
          <p className="text-sm font-medium">No fences match this view.</p>
          <p className="mt-1 text-xs text-muted">Create an App Fence, Folder Fence, Pinboard, or Tabbed Group above to start organizing.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((place) => {
            const tint = tintOf(place.tint);
            const tabs = place.tabs ?? [];
            const isApps = place.kind === "apps";
            const apps = place.apps ?? [];
            const isTabbed = tabs.length > 0;
            const badge = isApps ? "App Fence" : isTabbed ? "Tabbed" : place.kind === "shelf" ? "Pinboard" : isDiskPath(place.location) ? "Local Folder" : "Sample Folder";
            const itemCount =
              place.kind === "shelf"
                ? place.items.length
                : place.cwdId
                  ? nodes.filter((n) => n.parentId === place.cwdId).length
                  : null;
            const activeNode = place.cwdId ? nodeById(nodes, place.cwdId) : null;
            const subtitle = isTabbed
              ? tabs.map((t) => t.title).join(" · ")
              : place.kind === "shelf"
                ? `${itemCount ?? 0} ${itemCount === 1 ? "item pinned" : "items pinned"}`
                : isDiskPath(place.location)
                  ? place.location
                  : activeNode?.name || "No folder selected";

            return (
              <article
                key={place.id}
                className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 transition-colors hover:border-line/90"
                onContextMenu={(event) => {
                  const target = event.target as HTMLElement;
                  if (target.closest("input, textarea, select")) return;
                  event.preventDefault();
                  event.stopPropagation();
                  setPageMenu(null);
                  setCardMenu({ x: event.clientX, y: event.clientY, placeId: place.id });
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="size-3.5 shrink-0 rounded-full border border-white/25" style={{ background: tint.swatch }} />
                    <FenceTitleInput id={place.id} title={place.title} />
                  </div>
                  <span className="shrink-0 rounded-full border border-line bg-bg px-2 py-0.5 text-[11px] text-muted">{badge}</span>
                </div>

                {isApps ? (
                  <div className="flex min-h-10 items-center gap-1.5 rounded-lg bg-bg/60 px-3 py-2">
                    {apps.length === 0 ? (
                      <span className="text-xs text-muted">No apps yet — click Insert Apps.</span>
                    ) : (
                      <>
                        {apps.slice(0, 6).map((app) => (
                          <AppIconTile key={app.id} glyph={app.glyph} color={app.color} target={app.target} size="mini" />
                        ))}
                        {apps.length > 6 && <span className="ml-1 text-[11px] text-muted">+{apps.length - 6}</span>}
                        <span className="ml-auto text-[11px] text-muted">{apps.length} {apps.length === 1 ? "app" : "apps"}</span>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 rounded-lg bg-bg/60 px-3 py-2 text-xs text-muted">
                    <FolderOpen className="size-3.5 shrink-0 text-accent" />
                    <span className="min-w-0 flex-1 truncate">{subtitle}</span>
                    {itemCount !== null && place.kind !== "shelf" && (
                      <span className="shrink-0 tabular-nums text-fg/75">
                        {itemCount} {itemCount === 1 ? "item" : "items"}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {TINTS.map((item) => {
                      const active =
                        (place.customTint !== undefined ? place.customTint : customTintColor) === "" &&
                        (place.tint ?? "none") === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-label={`Set ${place.title} tint to ${item.label}`}
                          title={item.label}
                          className={"size-4 rounded-full border " + (active ? "scale-110 border-fg ring-2 ring-fg/60" : "border-white/20")}
                          style={{ background: item.swatch }}
                          onClick={() =>
                            useCanopy.getState().updatePlace(place.id, {
                              tint: item.id,
                              customTint: customTintColor ? "" : undefined,
                            })
                          }
                        />
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    aria-pressed={place.excludeFromQuickHide === true}
                    title="Keep this fence visible when Quick Hide is active"
                    onClick={() => useCanopy.getState().updatePlace(place.id, { excludeFromQuickHide: !place.excludeFromQuickHide })}
                    className={
                      (place.excludeFromQuickHide
                        ? "border-accent/50 bg-accent/15 text-accent "
                        : "border-line bg-bg text-muted hover:text-fg ") +
                      "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[10px] font-medium"
                    }
                  >
                    <Eye className="size-2.5" />
                    {place.excludeFromQuickHide ? "Always Visible" : "Pin"}
                  </button>
                </div>

                {displays.length > 1 && (
                  <label className="flex items-center gap-2 text-[11px] text-muted">
                    <Monitor className="size-3 shrink-0" />
                    <span className="shrink-0">Display</span>
                    <select
                      aria-label={`Move ${place.title} to display`}
                      value={place.displayId}
                      onChange={(event) => useCanopy.getState().movePlaceToDisplay(place.id, event.target.value)}
                      className="h-7 min-w-0 flex-1 rounded-md border border-line bg-bg px-2 text-xs text-fg"
                    >
                      {displays.map((d, idx) => (
                        <option key={d.id} value={d.id}>
                          {idx + 1}. {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {newTabFor === place.id && (
                  <form
                    className="grid gap-2 rounded-lg border border-line bg-bg p-2.5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      useCanopy.getState().addPanelTab(place.id, tabTitle, tabKind === "portal" ? tabLocation || "Documents" : "", tabKind);
                      setTabTitle("");
                      setTabLocation("");
                      setTabKind("portal");
                      setNewTabFor(null);
                    }}
                  >
                    <div className="flex gap-1" role="group" aria-label="Tab type">
                      {(
                        [
                          { id: "portal" as const, label: "Folder" },
                          { id: "apps" as const, label: "App Fence" },
                          { id: "shelf" as const, label: "Pinboard" },
                        ]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={tabKind === opt.id}
                          onClick={() => setTabKind(opt.id)}
                          className={
                            (tabKind === opt.id ? "bg-fg text-bg " : "border border-line bg-surface text-muted ") +
                            "h-6 flex-1 rounded-sm text-[11px] font-medium"
                          }
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <input
                      value={tabTitle}
                      placeholder={tabKind === "apps" ? "Apps tab label" : tabKind === "shelf" ? "Pinboard label" : "Tab label"}
                      onChange={(event) => setTabTitle(event.target.value)}
                      className="h-8 rounded-md border border-line bg-surface px-2 text-xs outline-none focus-visible:border-accent"
                    />
                    {tabKind === "portal" && (
                      <div className="flex gap-1.5">
                        <input
                          value={tabLocation}
                          placeholder="Folder (e.g. Downloads/Taxes or C:\Docs)"
                          onChange={(event) => setTabLocation(event.target.value)}
                          className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-xs outline-none focus-visible:border-accent"
                        />
                        {isWindows && (
                          <button
                            type="button"
                            onClick={() => {
                              void pickFolder().then((picked) => {
                                if (picked) setTabLocation(picked);
                              });
                            }}
                            className="h-8 shrink-0 rounded-md border border-line bg-surface px-2 text-xs hover:bg-surface-2"
                          >
                            Browse
                          </button>
                        )}
                      </div>
                    )}
                    <div className="flex gap-1.5">
                      <button type="submit" className="h-7 rounded-md bg-accent px-2.5 text-xs font-medium text-accent-ink">
                        Add Tab
                      </button>
                      <button type="button" className="h-7 rounded-md border border-line px-2.5 text-xs" onClick={() => setNewTabFor(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {isTabbed && tabs.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    {tabs.map((tab) => (
                      <span
                        key={tab.id}
                        className="inline-flex items-center gap-1 rounded-full border border-line bg-bg/70 px-2 py-0.5 text-[10px] text-muted"
                      >
                        <span className="text-fg/85">{tab.title}</span>
                        <span className="opacity-65">({tab.kind === "apps" ? "Apps" : tab.kind === "shelf" ? "Pins" : "Folder"})</span>
                        <button
                          type="button"
                          title={`Detach ${tab.title}`}
                          aria-label={`Detach ${tab.title}`}
                          className="ml-0.5 text-accent hover:underline"
                          onClick={() => useCanopy.getState().detachPanelTab(place.id, tab.id)}
                        >
                          split
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="mt-auto flex items-center gap-1 border-t border-line/70 pt-3">
                  <button
                    type="button"
                    className="h-7 shrink-0 rounded-md border border-line bg-bg px-1.5 text-[11px] hover:bg-surface-2"
                    onClick={() => {
                      useCanopy.getState().highlightPlace(place.id);
                      onOpenPreview();
                      window.setTimeout(() => {
                        if (useCanopy.getState().highlightedPlaceId === place.id) useCanopy.getState().highlightPlace(null);
                      }, 1800);
                    }}
                  >
                    Locate
                  </button>
                  <button
                    type="button"
                    className="h-7 shrink-0 rounded-md border border-line bg-bg px-1.5 text-[11px] hover:bg-surface-2"
                    onClick={() => useCanopy.getState().updatePlace(place.id, { collapsed: !place.collapsed })}
                  >
                    {place.collapsed ? "Expand" : "Roll up"}
                  </button>
                  {isApps && (
                    <button
                      type="button"
                      className="h-7 shrink-0 rounded-md border border-accent/45 bg-accent/12 px-1.5 text-[11px] font-medium text-accent hover:bg-accent/20"
                      onClick={() => setPickerFor(place.id)}
                    >
                      + Apps
                    </button>
                  )}
                  <button
                    type="button"
                    className="h-7 shrink-0 rounded-md border border-line bg-bg px-1.5 text-[11px] hover:bg-surface-2"
                    onClick={() => setNewTabFor((cur) => (cur === place.id ? null : place.id))}
                  >
                    + Tab
                  </button>
                  <button
                    type="button"
                    aria-label={`Duplicate ${place.title}`}
                    title="Duplicate"
                    className="ml-auto grid size-7 shrink-0 place-items-center rounded-md border border-line bg-bg text-muted hover:bg-surface-2 hover:text-fg"
                    onClick={() => useCanopy.getState().duplicatePlace(place.id)}
                  >
                    <Copy className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${place.title}`}
                    title="Delete"
                    className="grid size-7 shrink-0 place-items-center rounded-md border border-line bg-bg text-danger hover:bg-surface-2"
                    onClick={() => useCanopy.getState().removePlace(place.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {pickerFor && <AppPickerModal placeId={pickerFor} onClose={() => setPickerFor(null)} />}
      {cardMenu && (() => {
        const target = places.find((p) => p.id === cardMenu.placeId);
        if (!target) return null;
        const otherDisplays = displays.filter((d) => d.id !== target.displayId);
        const items: ContextMenuItem[] = [
          {
            type: "item",
            label: "Open on Canvas",
            onSelect: () => {
              useCanopy.getState().highlightPlace(target.id);
              onOpenPreview();
              window.setTimeout(() => {
                if (useCanopy.getState().highlightedPlaceId === target.id) useCanopy.getState().highlightPlace(null);
              }, 1800);
            },
          },
          ...(target.kind === "apps" ? [{ type: "item" as const, label: "Add apps…", onSelect: () => setPickerFor(target.id) }] : []),
          {
            type: "item",
            label: target.collapsed ? "Expand fence" : "Roll up fence",
            onSelect: () => useCanopy.getState().updatePlace(target.id, { collapsed: !target.collapsed }),
          },
          { type: "item", label: "Duplicate fence", onSelect: () => useCanopy.getState().duplicatePlace(target.id) },
          ...(otherDisplays.length > 0
            ? [
                { type: "separator" as const },
                ...otherDisplays.map((d) => ({
                  type: "item" as const,
                  label: `Move to ${d.name}`,
                  onSelect: () => useCanopy.getState().movePlaceToDisplay(target.id, d.id),
                })),
              ]
            : []),
          { type: "separator" },
          { type: "item", label: "Delete fence", danger: true, onSelect: () => useCanopy.getState().removePlace(target.id) },
        ];
        return <ContextMenu x={cardMenu.x} y={cardMenu.y} items={items} onClose={() => setCardMenu(null)} />;
      })()}
      {pageMenu && (
        <ContextMenu
          x={pageMenu.x}
          y={pageMenu.y}
          onClose={() => setPageMenu(null)}
          items={[
            { type: "item", label: `Switch to ${pageMenu.name}`, onSelect: () => useCanopy.getState().setPage(pageMenu.id) },
            { type: "item", label: "New Page", onSelect: () => useCanopy.getState().addPage() },
            ...(pages.length > 1
              ? [
                  { type: "separator" as const },
                  { type: "item" as const, label: `Delete ${pageMenu.name}`, danger: true, onSelect: () => useCanopy.getState().removePage(pageMenu.id) },
                ]
              : []),
          ]}
        />
      )}
    </div>
  );
}
