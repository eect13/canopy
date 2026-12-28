import { Keyboard, Layers, MousePointerClick, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Button } from "./ui";

export function GuideView({
  onReplayWalkthrough,
}: {
  onReplayWalkthrough: () => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">Guide</h1>
          <p className="mt-1 text-sm text-muted">
            Core desktop workflows and keyboard shortcuts.
          </p>
        </div>
        <Button className="h-9 px-3.5 text-xs" onClick={onReplayWalkthrough}>
          Replay Walkthrough
        </Button>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <GuideCard
          icon={<Layers className="size-4" />}
          title="Desktop & Win+D"
          items={[
            "Fences sit on your Windows wallpaper and remain visible after pressing Win+D.",
            "Right-click empty wallpaper for the native Windows desktop menu with Canopy actions at the top.",
          ]}
        />
        <GuideCard
          icon={<MousePointerClick className="size-4" />}
          title="Fences & Tabs"
          items={[
            "Drag title bars to move, edges or corner grip to resize, and double-click a title bar to roll up.",
            "Hold Shift while dragging one fence onto another header to merge them as tabs.",
          ]}
        />
        <GuideCard
          icon={<ShieldCheck className="size-4" />}
          title="Files, Tray & Admin Mode"
          items={[
            "Right-click any file or folder for the native Windows context menu and installed shell extensions.",
            "Normal mode supports File Explorer drag-and-drop; Administrator mode skips UAC prompts for Public Desktop items.",
            "Empty Recycle Bin always opens Windows' confirmation dialog. Quitting Canopy restores native desktop icons.",
          ]}
        />
        <GuideCard
          icon={<SlidersHorizontal className="size-4" />}
          title="Auto-Sort"
          items={[
            "Watch folders like Downloads — enabled rules run top-to-bottom, first match wins.",
            "Preview moves before applying, then undo any batch from the footer or History tab. Nothing is deleted.",
          ]}
        />
      </div>

      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="flex items-center gap-2">
          <Keyboard className="size-4 text-accent" />
          <h2 className="text-xs font-medium tracking-wider text-muted uppercase">Shortcuts</h2>
        </div>
        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
          <ShortcutRow keys="Win + D" desc="Show Desktop (Canopy stays visible)" />
          <ShortcutRow keys="Alt + Shift + Space" desc="Peek fences above open apps" />
          <ShortcutRow keys="Double-click wallpaper" desc="Quick Hide / Show all fences" />
          <ShortcutRow keys="Right-click & drag" desc="Draw a new fence" />
          <ShortcutRow keys="Enter" desc="Open selected item" />
          <ShortcutRow keys="F2" desc="Rename selected item" />
          <ShortcutRow keys="Delete" desc="Recycle file / remove app" />
          <ShortcutRow keys="Ctrl + X / C / V" desc="Cut, copy, and paste" />
          <ShortcutRow keys="Ctrl + F" desc="Quick filter" />
          <ShortcutRow keys="Escape" desc="Clear selection or close menu" />
        </div>
      </section>
    </div>
  );
}

function GuideCard({
  icon,
  title,
  items,
}: {
  icon: React.ReactNode;
  title: string;
  items: string[];
}) {
  return (
    <article className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-5">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent">
          {icon}
        </span>
        <h2 className="text-sm font-semibold text-fg">{title}</h2>
      </div>
      <ul className="flex flex-col gap-2 text-xs leading-relaxed text-muted">
        {items.map((line) => (
          <li key={line} className="flex gap-2">
            <span className="mt-1.5 size-1 shrink-0 rounded-full bg-accent/80" aria-hidden="true" />
            <span>{line}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function ShortcutRow({ keys, desc }: { keys: string; desc: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-line/60 bg-bg/50 px-3 py-2">
      <span className="text-muted">{desc}</span>
      <kbd className="shrink-0 rounded-md border border-line bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-fg">
        {keys}
      </kbd>
    </div>
  );
}
