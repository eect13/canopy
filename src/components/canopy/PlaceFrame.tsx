import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, MoreHorizontal } from "lucide-react";
import { pickFolder, runningInWindowsApp } from "@/lib/canopy/autostart";
import { sortPatch } from "@/lib/canopy/layout";
import { isDiskPath, parentDiskPath } from "@/lib/canopy/paths";
import type { Place, SortKey, Tint } from "@/lib/canopy/types";
import { useCanopy } from "@/lib/canopy/store";
import { TINTS, tintOf } from "@/lib/canopy/tints";
import { pathOf, pathSegments } from "@/lib/canopy/vfs";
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

export function PlaceFrame({ place }: { place: Place }) {
  const [menu, setMenu] = useState(false);
  const [peek, setPeek] = useState(false);
  const [draft, setDraft] = useState("");
  const [folderDraft, setFolderDraft] = useState(place.location);
  const [menuBox, setMenuBox] = useState({ top: 8, left: 8 });
  const menuRef = useRef<HTMLDivElement>(null);
  const hidden = useCanopy((state) => state.hiddenDisplayIds.includes(place.displayId));
  const dropTarget = useCanopy((state) => state.dropTargetId === place.id);
  const nodes = useCanopy((state) => state.nodes);
  const diskParent = place.kind === "portal" && isDiskPath(place.location) ? parentDiskPath(place.location) : null;
  const parentId = !diskParent && place.kind === "portal" && place.cwdId && place.cwdId !== place.rootId ? pathSegments(nodes, place.cwdId).at(-2)?.id : undefined;
  const folders = nodes.filter((node) => node.kind === "dir").map((node) => pathOf(nodes, node.id));
  const virtualFolder = place.kind === "portal" && !!place.cwdId && !isDiskPath(place.location);
  const rolled = place.collapsed && !peek;
  const tint = tintOf(place.tint);

  useEffect(() => {
    if (menu) setFolderDraft(place.location);
  }, [menu, place.location]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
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
  }, [menu, menuBox]);

  function onBarPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, button, select")) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = place.x;
    const originY = place.y;
    const move = (ev: globalThis.PointerEvent) => {
      useCanopy.getState().movePlace(place.id, originX + ev.clientX - startX, originY + ev.clientY - startY, false);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const current = useCanopy.getState().pages.flatMap((page) => page.places).find((item) => item.id === place.id);
      if (current) useCanopy.getState().movePlace(place.id, current.x, current.y, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function onResizePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const originW = place.w;
    const originH = place.h;
    const move = (ev: globalThis.PointerEvent) => {
      useCanopy.getState().resizePlace(place.id, originW + ev.clientX - startX, originH + ev.clientY - startY, false);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const current = useCanopy.getState().pages.flatMap((page) => page.places).find((item) => item.id === place.id);
      if (current) useCanopy.getState().resizePlace(place.id, current.w, current.h, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function chooseSort(sort: SortKey) {
    useCanopy.getState().updatePlace(place.id, sortPatch(place, useCanopy.getState().nodes, sort));
    setMenu(false);
  }

  function chooseTint(tint: Tint) {
    useCanopy.getState().updatePlace(place.id, { tint });
    setMenu(false);
  }

  function toggleCollapsed() {
    useCanopy.getState().updatePlace(place.id, { collapsed: !place.collapsed });
    setPeek(false);
  }

  function createEntry(kind: "file" | "dir") {
    const name = draft.trim();
    if (!name || !place.cwdId || isDiskPath(place.location)) return;
    if (kind === "file") useCanopy.getState().addFile(place.cwdId, name);
    else useCanopy.getState().addFolder(place.cwdId, name);
    setDraft("");
    setMenu(false);
  }

  function useFolder() {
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

  return (
    <section
      data-place-id={place.id}
      aria-label={place.title}
      className={
        "place flex flex-col overflow-hidden rounded-lg border border-line/80 shadow-lg backdrop-blur-md " +
        (place.collapsed ? "place-peek " : "") +
        (menu ? "z-30 " : peek ? "z-20 " : "z-10 ") +
        (hidden ? "pointer-events-none opacity-0 " : "") +
        (dropTarget ? "ring-2 ring-accent " : "") +
        " absolute"
      }
      onDoubleClick={(event) => event.stopPropagation()}
      onPointerEnter={() => {
        if (place.collapsed) setPeek(true);
      }}
      onPointerLeave={() => setPeek(false)}
      style={{ left: place.x, top: place.y, width: place.w, height: rolled ? 44 : place.h, background: tint.wash }}
    >
      <div
        className="relative flex h-11 shrink-0 cursor-grab items-center gap-1 px-2 active:cursor-grabbing"
        onPointerDown={onBarPointerDown}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest("input, button")) return;
          useCanopy.getState().updatePlace(place.id, { collapsed: !place.collapsed });
          setPeek(false);
        }}
      >
        <input
          aria-label="Place name"
          value={place.title}
          onChange={(event) => useCanopy.getState().updatePlace(place.id, { title: event.target.value })}
          className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none"
        />
        <IconButton
          aria-label={place.collapsed ? "Roll down" : "Roll up"}
          className="size-8 border-0"
          onClick={toggleCollapsed}
        >
          {place.collapsed ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
        </IconButton>
        <IconButton
          aria-label="Place actions"
          aria-expanded={menu}
          className="size-8 border-0"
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
      </div>
      {menu &&
        createPortal(
          <div ref={menuRef} className="fixed z-50 grid w-56 max-h-[calc(100dvh-16px)] gap-0.5 overflow-x-hidden overflow-y-auto rounded-md border border-line bg-bg p-1 text-sm shadow-lg [&>*]:min-w-0" style={{ top: menuBox.top, left: menuBox.left }} role="menu">
            <button type="button" role="menuitem" className="flex h-9 items-center gap-2 rounded-md px-2 text-left hover:bg-surface-2" onClick={() => useCanopy.getState().updatePlace(place.id, { view: place.view === "icons" ? "list" : "icons" })}>
              <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
              {place.view === "icons" ? "Show as list" : "Show as icons"}
            </button>
            <div className="mx-2 my-1 h-px bg-line" />
            <p className="px-2 pt-1 text-xs tracking-wide text-muted uppercase">Sort</p>
            {SORTS.map((sort) => (
              <button
                key={sort.value}
                type="button"
                role="menuitemradio"
                aria-checked={place.sort === sort.value}
                className="flex h-9 items-center gap-2 rounded-md px-2 text-left hover:bg-surface-2"
                onClick={() => chooseSort(sort.value)}
              >
                <span className={"size-1.5 shrink-0 rounded-full " + (place.sort === sort.value ? "bg-accent" : "bg-transparent")} />
                {sort.label}
              </button>
            ))}
            <p className="px-2 pt-2 text-xs tracking-wide text-muted uppercase">
              Tint
              <span className="ml-2 tracking-normal normal-case">{tint.label}</span>
            </p>
            <div className="grid grid-cols-8 gap-1 px-2 py-1.5" role="group" aria-label="Tint">
              {TINTS.map((item) => {
                const on = (place.tint ?? "none") === item.id;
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
            <div className="mx-2 my-1 h-px bg-line" />
            <form
              className="grid min-w-0 gap-1 px-2 py-1"
              onSubmit={(event) => {
                event.preventDefault();
                useFolder();
              }}
            >
              <label className="text-xs tracking-wide text-muted uppercase" htmlFor={`folder-${place.id}`}>
                Folder
              </label>
              <input
                id={`folder-${place.id}`}
                list={`folders-${place.id}`}
                aria-label="Folder location"
                value={folderDraft}
                placeholder="Downloads/Taxes or C:\\Folder"
                onChange={(event) => setFolderDraft(event.target.value)}
                className="h-8 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-sm outline-none"
              />
              <datalist id={`folders-${place.id}`}>
                {folders.map((folder) => (
                  <option key={folder} value={folder} />
                ))}
              </datalist>
              <div className="grid grid-cols-2 gap-1">
                <button type="submit" className="h-8 rounded-md border border-line bg-surface-2 text-sm">
                  Use
                </button>
                <button type="button" className="h-8 rounded-md border border-line text-sm" onClick={browseFolder}>
                  Browse
                </button>
              </div>
            </form>
            {place.kind === "shelf" && (
              <button type="button" role="menuitem" className="flex h-9 items-center gap-2 rounded-md px-2 text-left hover:bg-surface-2" onClick={() => { useCanopy.getState().addNote(place.id); setMenu(false); }}>
                <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
                Add note
              </button>
            )}
            {virtualFolder && (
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
                  placeholder="New name"
                  onChange={(event) => setDraft(event.target.value)}
                  className="h-8 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-sm outline-none"
                />
                <div className="grid grid-cols-2 gap-1">
                  <button type="submit" disabled={!draft.trim()} className="h-8 rounded-md border border-line bg-surface-2 text-sm disabled:opacity-40">
                    File
                  </button>
                  <button type="button" disabled={!draft.trim()} className="h-8 rounded-md border border-line text-sm disabled:opacity-40" onClick={() => createEntry("dir")}>
                    Folder
                  </button>
                </div>
              </form>
            )}
            {(parentId || diskParent) && (
              <button
                type="button"
                role="menuitem"
                className="flex h-9 items-center gap-2 rounded-md px-2 text-left hover:bg-surface-2"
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
            <div className="mx-2 my-1 h-px bg-line" />
            <button type="button" role="menuitem" className="flex h-9 items-center gap-2 rounded-md px-2 text-left hover:bg-surface-2" onClick={() => { useCanopy.getState().duplicatePlace(place.id); setMenu(false); }}>
              <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
              Duplicate
            </button>
            <button type="button" role="menuitem" className="flex h-9 items-center gap-2 rounded-md px-2 text-left text-danger hover:bg-surface-2" onClick={() => { useCanopy.getState().removePlace(place.id); setMenu(false); }}>
              <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
              Delete
            </button>
          </div>,
          document.body,
        )}
      {!rolled && (place.kind === "portal" ? <PortalView place={place} /> : <ShelfView place={place} />)}
      {!rolled && (
        <button
          type="button"
          aria-label="Resize place"
          className="place-chrome absolute right-0 bottom-0 size-6 cursor-nwse-resize focus-visible:outline-2 focus-visible:outline-accent"
          onPointerDown={onResizePointerDown}
        />
      )}
    </section>
  );
}
