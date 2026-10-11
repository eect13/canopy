import { Search } from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { snap } from "@/lib/canopy/layout";
import { DEFAULT_SEARCH_AT, useCanopy } from "@/lib/canopy/store";
import { PlaceFrame } from "./PlaceFrame";

export function Desk({ showPages }: { showPages: boolean }) {
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const page = pages.find((item) => item.id === pageId) ?? pages[0];
  const display = useCanopy((state) => state.displays.find((item) => item.id === state.displayId) ?? state.displays[0]);
  const wallpaper = useCanopy((state) => state.wallpaper);
  const hidden = useCanopy((state) => state.hiddenDisplayIds.includes(state.displayId));
  const searchWidget = useCanopy((state) => state.searchWidget);
  const searchAt = useCanopy((state) => state.searchAt);
  const query = useCanopy((state) => state.query);
  if (!page || !display) return null;
  const places = page.places.filter((place) => place.displayId === display.id);
  const bottom = Math.max(display.height, ...places.map((place) => place.y + (place.collapsed ? 44 : place.h) + 24));
  const right = Math.max(display.width, ...places.map((place) => place.x + place.w + 32));

  function onDeskDoubleClick(event: { target: EventTarget; currentTarget: EventTarget }) {
    const target = event.target as HTMLElement;
    if (target.closest("section, button, input, select, textarea, form")) return;
    useCanopy.getState().toggleHidden();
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
      useCanopy.getState().setSearchAt(origin.x + ev.clientX - startX, origin.y + ev.clientY - startY, false);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (!moved) return;
      const at = useCanopy.getState().searchAt;
      const enabled = useCanopy.getState().snap;
      useCanopy.getState().setSearchAt(snap(at.x, enabled), snap(at.y, enabled), true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div className="relative min-h-full" onDoubleClick={onDeskDoubleClick}>
      <div
        className={"desk-wallpaper absolute left-0 top-0 " + (wallpaper === "grove" ? "desk-wallpaper-grove" : "desk-wallpaper-plain")}
        style={{ width: display.width, height: display.height }}
      />
      <div className="relative p-3" style={{ minHeight: bottom, minWidth: right }}>
        {searchWidget && (
          <form
            className="absolute z-20 flex h-11 w-64 cursor-grab items-center gap-2 rounded-lg border border-line bg-bg/80 px-2 shadow-lg backdrop-blur-md active:cursor-grabbing"
            style={{
              top: showPages && searchAt.x === DEFAULT_SEARCH_AT.x && searchAt.y === DEFAULT_SEARCH_AT.y ? 52 : searchAt.y,
              left: searchAt.x,
            }}
            aria-label="Desktop search"
            onSubmit={(event) => event.preventDefault()}
            onDoubleClick={(event) => event.stopPropagation()}
            onPointerDown={dragSearch}
          >
            <span title="Drag to move" className="grid size-8 shrink-0 place-items-center">
              <Search className="size-4 text-muted" />
            </span>
            <input
              aria-label="Desktop search"
              value={query}
              placeholder="Search"
              onChange={(event) => useCanopy.getState().setQuery(event.target.value)}
              className="h-11 min-w-0 flex-1 cursor-text bg-transparent text-sm outline-none"
            />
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
        {!hidden && places.length === 0 && (
          <div className="relative z-10 max-w-xs px-3 py-4">
            <p className="text-sm">This page has no places.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="h-11 rounded-full bg-accent px-3 text-sm font-medium text-accent-ink" onClick={() => useCanopy.getState().addPlace("portal")}>
                New portal
              </button>
              <button type="button" className="h-11 rounded-full border border-line bg-bg/80 px-3 text-sm" onClick={() => useCanopy.getState().addPlace("shelf")}>
                New shelf
              </button>
            </div>
          </div>
        )}
        {!hidden && places.map((place) => <PlaceFrame key={place.id} place={place} />)}
      </div>
    </div>
  );
}
