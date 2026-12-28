import { useRef } from "react";
import { BringToFront, EyeOff, Layers, Lock, Monitor, Plus, Trash2 } from "lucide-react";
import { PEEK_HOTKEYS, useCanopy } from "@/lib/canopy/store";
import type { PeekHotkey } from "@/lib/canopy/types";
import { runningInWindowsApp } from "@/lib/canopy/windows";
import { Switch } from "./ui";

function PageNameInput({ id, name }: { id: string; name: string }) {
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
      input.value = name;
      return;
    }
    if (trimmed !== name) useCanopy.getState().renamePage(id, trimmed);
  };
  return (
    <input
      key={`${id}:${name}`}
      ref={inputRef}
      aria-label={`${name} page name`}
      defaultValue={name}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          cancelledRef.current = false;
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          cancelledRef.current = true;
          event.currentTarget.value = name;
          event.currentTarget.blur();
        }
      }}
      onBlur={commit}
      className="w-full bg-transparent text-sm font-medium outline-none focus-visible:underline"
    />
  );
}

export function PagesPeekView() {
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const peekMode = useCanopy((state) => state.peekMode);
  const peekHotkey = useCanopy((state) => state.peekHotkey);
  const privacyMode = useCanopy((state) => state.privacyMode);
  const desktopPanelsEnabled = useCanopy((state) => state.desktopPanelsEnabled);
  const hideWindowsDesktopIcons = useCanopy((state) => state.hideWindowsDesktopIcons);
  const hidden = useCanopy((state) => state.hiddenDisplayIds.includes(state.displayId));
  const isWindows = runningInWindowsApp();

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-6">
      <header>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">Pages &amp; Peek</h1>
        <p className="mt-1 text-sm text-muted">
          Switch desktop pages and manage quick overlays.
        </p>
      </header>

      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Desktop Pages</h2>
            <p className="mt-1 text-sm text-muted">Organize separate layouts per desktop page.</p>
          </div>
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-ink"
            onClick={() => useCanopy.getState().addPage()}
          >
            <Plus className="size-3.5" />
            New Page
          </button>
        </div>

        <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {pages.map((p) => {
            const active = p.id === pageId;
            return (
              <li
                key={p.id}
                className={
                  (active ? "border-accent bg-bg/90 " : "border-line bg-bg/40 ") +
                  "flex items-center gap-2.5 rounded-xl border p-3"
                }
              >
                <button
                  type="button"
                  aria-label={`Switch to ${p.name}`}
                  className={
                    (active ? "bg-accent text-accent-ink " : "bg-surface-2 text-muted ") +
                    "grid size-8 shrink-0 place-items-center rounded-lg"
                  }
                  onClick={() => useCanopy.getState().setPage(p.id)}
                >
                  <Layers className="size-4" />
                </button>
                <div className="min-w-0 flex-1">
                  <PageNameInput id={p.id} name={p.name} />
                  <p className="text-xs text-muted">
                    {p.places.length} {p.places.length === 1 ? "fence" : "fences"}
                    {active ? " · Active" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={pages.length < 2}
                  aria-label={`Delete ${p.name}`}
                  className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger disabled:opacity-30"
                  onClick={() => useCanopy.getState().removePage(p.id)}
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <FeatureCard
          icon={<BringToFront className="size-4" />}
          title="Peek Over Open Apps"
          description="Temporarily float desktop fences above all open windows so you can grab files without minimizing anything."
          active={peekMode}
          activeLabel="Peek Active"
          inactiveLabel="Activate Peek"
          onToggle={() => useCanopy.getState().togglePeek()}
        >
          <label className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
            <span>Global hotkey</span>
            <select
              aria-label="Peek global hotkey"
              value={peekHotkey}
              onChange={(event) => void useCanopy.getState().setPeekHotkey(event.target.value as PeekHotkey)}
              className="h-7 rounded-md border border-line bg-bg px-2 text-xs text-fg"
            >
              {PEEK_HOTKEYS.map((combo) => (
                <option key={combo} value={combo}>
                  {combo === "Off" ? "Disabled" : combo}
                </option>
              ))}
            </select>
          </label>
        </FeatureCard>
        <FeatureCard
          icon={<Lock className="size-4" />}
          title="Privacy Mode"
          description="Blur file names and contents inside every fence during meetings, demos, or screen sharing."
          active={privacyMode}
          activeLabel="Blurred"
          inactiveLabel="Enable Blur"
          onToggle={() => useCanopy.getState().togglePrivacy()}
        />
        <FeatureCard
          icon={<EyeOff className="size-4" />}
          title="Quick Hide Fences"
          description="Hide all desktop fences cleanly when you want an unobstructed wallpaper. Double-click the desktop to toggle."
          active={hidden}
          activeLabel="Fences Hidden"
          inactiveLabel="Hide All"
          onToggle={() => useCanopy.getState().toggleHidden()}
        />
        <article className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
          <div className="flex items-start gap-3">
            <div className={(desktopPanelsEnabled ? "bg-accent/15 text-accent border border-accent/35 " : "bg-surface-2 text-muted ") + "grid size-9 shrink-0 place-items-center rounded-lg"}>
              <Monitor className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-medium">Desktop Integration</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {isWindows
                  ? "Control live wallpaper fences and native Windows icon visibility."
                  : "Applies inside the native Windows app."}
              </p>
            </div>
          </div>
          <div className="mt-auto grid gap-0.5 border-t border-line/60 pt-2">
            <Switch
              checked={desktopPanelsEnabled}
              label="Live desktop fences"
              onClick={() => useCanopy.getState().setDesktopPanelsEnabled(!desktopPanelsEnabled)}
            />
            <Switch
              checked={hideWindowsDesktopIcons}
              label="Hide native Windows icons"
              onClick={() => void useCanopy.getState().setHideWindowsDesktopIcons(!hideWindowsDesktopIcons)}
            />
          </div>
        </article>
      </section>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  description,
  active,
  activeLabel,
  inactiveLabel,
  onToggle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  active: boolean;
  activeLabel: string;
  inactiveLabel: string;
  onToggle: () => void;
  children?: React.ReactNode;
}) {
  return (
    <article className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <div className={(active ? "bg-accent/15 text-accent border border-accent/35 " : "bg-surface-2 text-muted ") + "grid size-9 shrink-0 place-items-center rounded-lg"}>
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium">{title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted">{description}</p>
        </div>
      </div>
      {children}
      <div className="mt-auto pt-1">
        <button
          type="button"
          aria-pressed={active}
          className={
            (active
              ? "border border-accent/50 bg-accent/15 text-accent "
              : "border border-line bg-bg text-fg hover:bg-surface-2 ") +
            "h-8 rounded-lg px-3.5 text-xs font-medium"
          }
          onClick={onToggle}
        >
          {active ? activeLabel : inactiveLabel}
        </button>
      </div>
    </article>
  );
}
