import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Minus, Square, X } from "lucide-react";
import { useCanopy, DEFAULT_FRAME } from "@/lib/canopy/store";
import { chosenMoves } from "@/lib/canopy/arbor";
import { diskDirty, runningInWindowsApp, syncStartup } from "@/lib/canopy/autostart";
import { ArborPanel } from "./ArborPanel";
import { Desk } from "./Desk";
import { Inspector } from "./Inspector";
import { OptionsPanel } from "./TopBar";

type Module = "page" | "arbor" | "settings";
type MenuId = "file" | "page" | "arrange" | "tools";
type Shell = "open" | "minimized" | "closed";

const item =
  "flex min-h-9 w-full items-center gap-2 rounded-sm px-2 text-left text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent disabled:text-muted disabled:hover:bg-transparent";

export function CanopyApp() {
  const confirm = useCanopy((state) => state.confirm);
  const previewMoves = useCanopy((state) => state.previewMoves);
  const skippedIds = useCanopy((state) => state.skippedIds);
  const chosen = chosenMoves(previewMoves, skippedIds);
  const copies = chosen.filter((move) => move.action === "copy").length;
  const wallpaper = useCanopy((state) => state.wallpaper);
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const selectedId = useCanopy((state) => state.selectedId);
  const status = useCanopy((state) => state.status);
  const hidden = useCanopy((state) => state.hiddenDisplayIds.includes(state.displayId));
  const page = pages.find((item) => item.id === pageId) ?? pages[0];
  const placeCount = page?.places.length ?? 0;
  const frame = useCanopy((state) => state.frame);
  const [shell, setShell] = useState<Shell>("open");
  const [menu, setMenu] = useState<MenuId | null>(null);
  const [module, setModule] = useState<Module>("page");
  const menuRef = useRef<HTMLDivElement>(null);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    useCanopy.getState().hydrate();
    let cancel = false;
    void syncStartup(useCanopy.getState().autoStart)
      .then((result) => {
        if (cancel) return;
        if (result.enabled !== useCanopy.getState().autoStart) useCanopy.getState().setAutoStart(result.enabled);
      })
      .catch(() => {});
    const current = useCanopy.getState().frame;
    const untouched =
      current.x === DEFAULT_FRAME.x &&
      current.y === DEFAULT_FRAME.y &&
      current.w === DEFAULT_FRAME.w &&
      current.h === DEFAULT_FRAME.h &&
      !current.maximized;
    if (untouched) {
      const taskbar = 44;
      const width = Math.min(720, Math.max(360, window.innerWidth - 32));
      const height = Math.min(440, Math.max(280, Math.round(window.innerHeight * 0.46)));
      useCanopy.getState().setFrame({
        x: 16,
        y: Math.max(16, window.innerHeight - taskbar - height - 12),
        w: width,
        h: height,
      });
    }
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const store = useCanopy.getState();
      if (!store.keysOn) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      const key = event.key.toLowerCase();
      if (key === "n" || key === "p") {
        setShell("open");
        setModule("page");
        store.addPlace(key === "p" ? "shelf" : "portal");
      }
      if (key === "h") store.toggleHidden();
      if (key === "o") {
        setShell("open");
        setModule("arbor");
      }
      if (key >= "1" && key <= "9") {
        const next = store.pages[Number(key) - 1];
        if (next) {
          store.setPage(next.id);
          setModule("page");
          setShell("open");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => useCanopy.getState().tickAuto(), 30_000);
    const disk = window.setInterval(() => {
      const store = useCanopy.getState();
      if (!store.organizer.auto || !runningInWindowsApp()) return;
      void diskDirty().then((dirty) => {
        if (dirty) void store.preview();
      });
    }, 4_000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(disk);
    };
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(null);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);

  function openModule(next: Module) {
    setModule(next);
    setShell("open");
    setMenu(null);
  }

  function exportLayout() {
    const json = useCanopy.getState().exportSnapshot();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "canopy-layout.json";
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setMenu(null);
  }

  function dragWindow(event: ReactPointerEvent<HTMLDivElement>) {
    const origin = useCanopy.getState().frame;
    if (origin.maximized || shell !== "open") return;
    if ((event.target as HTMLElement).closest("button, input")) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const move = (ev: PointerEvent) => {
      const maxX = Math.max(8, window.innerWidth - 160);
      const maxY = Math.max(8, window.innerHeight - 44 - 48);
      useCanopy.getState().setFrame(
        {
          x: Math.min(maxX, Math.max(0, origin.x + ev.clientX - startX)),
          y: Math.min(maxY, Math.max(0, origin.y + ev.clientY - startY)),
        },
        false,
      );
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      useCanopy.getState().setFrame(useCanopy.getState().frame, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function resizeWindow(event: ReactPointerEvent<HTMLButtonElement>) {
    event.stopPropagation();
    const origin = useCanopy.getState().frame;
    const startX = event.clientX;
    const startY = event.clientY;
    const move = (ev: PointerEvent) => {
      const maxW = Math.max(360, window.innerWidth - origin.x - 8);
      const maxH = Math.max(240, window.innerHeight - origin.y - 52);
      useCanopy.getState().setFrame(
        {
          w: Math.min(maxW, Math.max(360, origin.w + ev.clientX - startX)),
          h: Math.min(maxH, Math.max(240, origin.h + ev.clientY - startY)),
        },
        false,
      );
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      useCanopy.getState().setFrame(useCanopy.getState().frame, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const wallpaperClass = wallpaper === "grove" ? "desk-wallpaper-grove" : "desk-wallpaper-plain";
  const moduleLabel = module === "arbor" ? "Arbor" : module === "settings" ? "Settings" : (page?.name ?? "Page");
  const floating = !frame.maximized;
  const programOpen = shell === "open";

  return (
    <div className={"relative h-dvh overflow-hidden text-fg " + wallpaperClass}>
      <div className="absolute inset-0 z-0 overflow-auto pb-12">
        <Desk showPages={shell !== "open" && pages.length > 1} />
      </div>
      {programOpen && (
        <div
          className={
            floating
              ? "absolute z-40 flex flex-col rounded-md border border-line bg-bg shadow-2xl"
              : "absolute top-0 right-0 left-0 bottom-11 z-40 flex flex-col bg-bg"
          }
          style={floating ? { left: frame.x, top: frame.y, width: frame.w, height: frame.h, maxWidth: "calc(100% - 16px)" } : undefined}
        >
          <div
            className="flex h-9 shrink-0 cursor-grab items-center rounded-t-md bg-surface active:cursor-grabbing"
            onPointerDown={dragWindow}
            onDoubleClick={() => useCanopy.getState().setFrame({ maximized: !useCanopy.getState().frame.maximized })}
          >
            <p className="px-3 text-sm">Canopy</p>
            <div className="ml-auto flex h-full">
              <CaptionButton label="Minimize" onClick={() => { setShell("minimized"); setMenu(null); }}>
                <Minus className="size-3.5" />
              </CaptionButton>
              <CaptionButton label={frame.maximized ? "Restore down" : "Maximize"} onClick={() => useCanopy.getState().setFrame({ maximized: !frame.maximized })}>
                <Square className="size-3" />
              </CaptionButton>
              <CaptionButton label="Close" danger onClick={() => { setShell("closed"); setMenu(null); }}>
                <X className="size-3.5" />
              </CaptionButton>
            </div>
          </div>
          <div className="relative z-30 flex h-9 shrink-0 items-center gap-1 border-b border-line px-1" ref={menuRef}>
            <div className="relative">
              <MenuTitle id="file" open={menu} setOpen={setMenu}>File</MenuTitle>
              {menu === "file" && (
                <Drop>
                  <MenuButton onClick={() => { useCanopy.getState().addPlace("portal"); openModule("page"); }}>New portal</MenuButton>
                  <MenuButton onClick={() => { useCanopy.getState().addPlace("shelf"); openModule("page"); }}>New shelf</MenuButton>
                  <MenuButton disabled={!selectedId} onClick={() => { if (selectedId) useCanopy.getState().pinNode(selectedId); setMenu(null); }}>
                    <span>
                      Pin to shelf
                      {!selectedId && <span className="block text-xs text-muted">Select a file first.</span>}
                    </span>
                  </MenuButton>
                  <div className="my-1 h-px bg-line" />
                  <MenuButton onClick={exportLayout}>Export layout</MenuButton>
                  <MenuButton onClick={() => { importRef.current?.click(); setMenu(null); }}>Import layout</MenuButton>
                  <div className="my-1 h-px bg-line" />
                  <MenuButton onClick={() => { useCanopy.getState().ask("reset"); setMenu(null); }}>Restore sample</MenuButton>
                </Drop>
              )}
            </div>
            <div className="relative">
              <MenuTitle id="page" open={menu} setOpen={setMenu}>Page</MenuTitle>
              {menu === "page" && (
                <Drop>
                  {pages.map((itemPage) => (
                    <MenuButton key={itemPage.id} checked={itemPage.id === pageId} onClick={() => { useCanopy.getState().setPage(itemPage.id); openModule("page"); }}>
                      {itemPage.name}
                    </MenuButton>
                  ))}
                  <div className="my-1 h-px bg-line" />
                  <MenuButton onClick={() => { useCanopy.getState().addPage(); openModule("page"); }}>New page</MenuButton>
                  <button type="button" role="menuitem" className={item} disabled={pages.length < 2} onClick={() => { useCanopy.getState().removePage(useCanopy.getState().pageId); setMenu(null); }}>
                    <span className="size-1.5 shrink-0 rounded-full bg-transparent" />
                    <span>
                      Delete this page
                      {pages.length < 2 && <span className="block text-xs text-muted">Keep one page.</span>}
                    </span>
                  </button>
                </Drop>
              )}
            </div>
            <div className="relative">
              <MenuTitle id="arrange" open={menu} setOpen={setMenu}>Arrange</MenuTitle>
              {menu === "arrange" && (
                <Drop>
                  <MenuButton checked={hidden} onClick={() => { useCanopy.getState().toggleHidden(); setMenu(null); }}>Hide places</MenuButton>
                  <MenuButton onClick={() => { useCanopy.getState().rollPlaces(true); setMenu(null); }}>Roll up all</MenuButton>
                  <MenuButton onClick={() => { useCanopy.getState().rollPlaces(false); setMenu(null); }}>Roll down all</MenuButton>
                  <MenuButton onClick={() => setShell("minimized")}>Show desktop</MenuButton>
                </Drop>
              )}
            </div>
            <div className="relative">
              <MenuTitle id="tools" open={menu} setOpen={setMenu}>Tools</MenuTitle>
              {menu === "tools" && (
                <Drop>
                  <MenuButton checked={module === "arbor"} onClick={() => openModule("arbor")}>Arbor</MenuButton>
                  <MenuButton checked={module === "settings"} onClick={() => openModule("settings")}>Settings</MenuButton>
                </Drop>
              )}
            </div>
          </div>
          <div className="flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-2" aria-label="Pages">
            {pages.map((itemPage) =>
              itemPage.id === pageId ? (
                <PageName key={itemPage.id} name={itemPage.name} onFocus={() => setModule("page")} />
              ) : (
                <button
                  key={itemPage.id}
                  type="button"
                  className="h-7 shrink-0 rounded-sm px-2 text-sm text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
                  onClick={() => { useCanopy.getState().setPage(itemPage.id); setModule("page"); }}
                >
                  {itemPage.name}
                </button>
              ),
            )}
            <button type="button" className="h-7 shrink-0 rounded-sm px-2 text-sm text-muted hover:bg-surface-2 hover:text-fg" onClick={() => { useCanopy.getState().addPage(); setModule("page"); }}>
              New page
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {module === "page" && <PlacesBoard />}
            {module === "arbor" && <ArborPanel />}
            {module === "settings" && (
              <div className="mx-auto max-w-lg py-2">
                <OptionsPanel />
              </div>
            )}
          </div>
          <footer className="flex h-8 shrink-0 items-center gap-3 border-t border-line px-3 text-xs text-muted">
            <span>{placeCount} {placeCount === 1 ? "place" : "places"}</span>
            <span className="min-w-0 flex-1 truncate text-fg">{status || (hidden ? "Places hidden" : "Ready")}</span>
          </footer>
          {floating && (
            <button
              type="button"
              aria-label="Resize window"
              className="absolute right-0 bottom-0 size-6 cursor-nwse-resize focus-visible:outline-2 focus-visible:outline-accent"
              onPointerDown={resizeWindow}
            />
          )}
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            aria-label="Import layout file"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              void file.text().then((text) => useCanopy.getState().stageImport(text));
            }}
          />
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 z-30 flex h-11 items-center gap-2 border-t border-line bg-surface px-2">
        <button
          type="button"
          className="h-8 rounded-sm bg-fg px-3 text-sm text-bg focus-visible:outline-2 focus-visible:outline-accent"
          onClick={() => setShell("open")}
        >
          Canopy
        </button>
        {shell !== "closed" && (
          <button
            type="button"
            aria-pressed={shell === "open"}
            className={(shell === "open" ? "bg-bg " : "bg-surface-2 ") + "h-8 rounded-sm border border-line px-3 text-sm focus-visible:outline-2 focus-visible:outline-accent"}
            onClick={() => setShell(shell === "open" ? "minimized" : "open")}
          >
            {moduleLabel}
          </button>
        )}
        {hidden && <span className="ml-auto min-w-0 truncate text-xs text-muted">Places hidden</span>}
      </div>
      <Inspector />
      {confirm && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className="w-full max-w-sm rounded-md border border-line bg-surface p-4">
            <h2 id="confirm-title" className="font-display text-2xl tracking-tight">
              {confirm === "apply"
                ? copies > 0
                  ? `Move ${chosen.length - copies} and copy ${copies}?`
                  : `Move ${chosen.length} files?`
                : confirm === "import"
                  ? "Replace this desk?"
                  : "Restore the sample desk?"}
            </h2>
            <p className="mt-2 text-sm text-muted">
              {confirm === "apply"
                ? "You can undo this batch. Nothing is deleted."
                : confirm === "import"
                  ? "The current layout is replaced by the file. Export first if you want a copy."
                  : "The layout and the files in this workspace go back to the sample."}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="h-11 rounded-full bg-accent px-3 text-sm font-medium text-accent-ink"
                onClick={() => {
                  const store = useCanopy.getState();
                  if (confirm === "apply") store.apply();
                  else if (confirm === "import") store.commitImport();
                  else store.reset();
                }}
              >
                {confirm === "apply" ? "Apply" : confirm === "import" ? "Replace" : "Restore"}
              </button>
              <button type="button" className="h-11 rounded-full border border-line px-3 text-sm" onClick={() => useCanopy.getState().ask(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PageName({ name, onFocus }: { name: string; onFocus: () => void }) {
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name]);
  return (
    <input
      aria-label="Page name"
      value={value}
      onChange={(event) => {
        setValue(event.target.value);
        const next = event.target.value.trim();
        if (next) useCanopy.getState().renamePage(useCanopy.getState().pageId, next);
      }}
      onBlur={() => {
        if (!value.trim()) setValue(name);
      }}
      onFocus={onFocus}
      style={{ width: `${Math.max(6, value.length + 2)}ch` }}
      className="h-7 shrink-0 rounded-sm bg-fg px-2 text-sm text-bg outline-none"
    />
  );
}

function PlacesBoard() {
  const pages = useCanopy((state) => state.pages);
  const pageId = useCanopy((state) => state.pageId);
  const displayId = useCanopy((state) => state.displayId);
  const page = pages.find((item) => item.id === pageId) ?? pages[0];
  if (!page) return null;
  const places = page.places.filter((place) => place.displayId === displayId);
  return (
    <div className="px-3 py-2">
      {places.length === 0 ? (
        <div className="px-1 py-6">
          <p className="text-sm">This page has no places.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="h-9 rounded-full bg-accent px-3 text-sm font-medium text-accent-ink" onClick={() => useCanopy.getState().addPlace("portal")}>
              New portal
            </button>
            <button type="button" className="h-9 rounded-full border border-line px-3 text-sm" onClick={() => useCanopy.getState().addPlace("shelf")}>
              New shelf
            </button>
          </div>
        </div>
      ) : (
        <ul className="flex flex-col">
          {places.map((place) => (
            <li key={place.id} className="flex min-h-9 items-center gap-2 border-b border-line">
              <span className="min-w-0 flex-1 truncate text-sm">{place.title}</span>
              <button
                type="button"
                className="h-8 rounded-sm px-2 text-sm text-muted hover:bg-surface-2 hover:text-fg"
                onClick={() => useCanopy.getState().updatePlace(place.id, { collapsed: !place.collapsed })}
              >
                {place.collapsed ? "Roll down" : "Roll up"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CaptionButton({ label, onClick, children, danger, disabled }: { label: string; onClick: () => void; children: ReactNode; danger?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      className={(danger ? "hover:bg-danger hover:text-accent-ink " : "hover:bg-bg ") + "grid h-9 w-11 place-items-center focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function MenuTitle({ id, open, setOpen, children }: { id: MenuId; open: MenuId | null; setOpen: (id: MenuId | null) => void; children: ReactNode }) {
  const on = open === id;
  return (
    <button
      type="button"
      aria-expanded={on}
      aria-haspopup="menu"
      className={(on ? "bg-surface-2 " : "hover:bg-surface-2 ") + "inline-flex h-7 items-center rounded-sm px-2 text-sm focus-visible:outline-2 focus-visible:outline-accent"}
      onClick={() => setOpen(on ? null : id)}
    >
      {children}
    </button>
  );
}

function Drop({ children }: { children: ReactNode }) {
  return (
    <div role="menu" className="absolute top-full left-0 z-40 mt-1 grid w-56 rounded-md border border-line bg-bg p-1 shadow-lg">
      {children}
    </div>
  );
}

function MenuButton({ children, onClick, checked, disabled }: { children: ReactNode; onClick: () => void; checked?: boolean; disabled?: boolean }) {
  return (
    <button type="button" role={checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={checked} disabled={disabled} className={item} onClick={onClick}>
      <span className={"size-1.5 shrink-0 rounded-full " + (checked ? "bg-accent" : "bg-transparent")} />
      {children}
    </button>
  );
}
