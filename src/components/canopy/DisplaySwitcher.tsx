import { Monitor, Plus, Star } from "lucide-react";
import { useCanopy } from "@/lib/canopy/store";

export function DisplaySwitcher({ compact = false }: { compact?: boolean }) {
  const displays = useCanopy((state) => state.displays);
  const displayId = useCanopy((state) => state.displayId);
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const page = pages.find((p) => p.id === pageId) ?? pages[0];

  if (displays.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Displays">
      {displays.map((display, idx) => {
        const active = display.id === displayId;
        const count = page?.places.filter((p) => p.displayId === display.id).length ?? 0;
        const single = displays.length === 1;
        return (
          <button
            key={display.id}
            type="button"
            aria-pressed={active}
            title={`${display.name} · ${display.width}×${display.height}${display.primary ? " (Primary)" : ""}`}
            onClick={() => useCanopy.getState().setDisplay(display.id)}
            className={
              (active
                ? "border border-accent/45 bg-accent/14 text-fg "
                : "border border-line bg-bg text-muted hover:bg-surface-2 hover:text-fg ") +
              (compact ? "h-7 px-2.5 text-[11px] " : "h-8 px-3 text-xs ") +
              "inline-flex items-center gap-1.5 rounded-full font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent"
            }
          >
            <Monitor className={(compact ? "size-3 shrink-0 " : "size-3.5 shrink-0 ") + (active ? "text-accent" : "")} />
            <span className="max-w-36 truncate">{single ? display.name : `${idx + 1}. ${display.name}`}</span>
            {display.primary && !single && <Star className="size-2.5 shrink-0 fill-current opacity-80" aria-label="Primary" />}
            <span className={active ? "opacity-75" : "text-muted"}>
              {single ? `${display.width}×${display.height}` : count}
            </span>
          </button>
        );
      })}
      <button
        type="button"
        aria-label="Add display"
        title="Add another monitor layout"
        onClick={() => useCanopy.getState().addDisplay()}
        className={
          (compact ? "h-7 px-2 text-[11px] " : "h-8 px-2.5 text-xs ") +
          "inline-flex items-center gap-1 rounded-full border border-dashed border-line text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
        }
      >
        <Plus className="size-3" />
        {displays.length === 1 ? "Add Display" : ""}
      </button>
    </div>
  );
}
