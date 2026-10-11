import { useState } from "react";
import { Magnet, Plus, Trash2 } from "lucide-react";
import { registerAutoStart } from "@/lib/canopy/autostart";
import { useCanopy } from "@/lib/canopy/store";
import { Button, IconButton, Switch } from "./ui";

function DisplaySize({ display }: { display: { id: string; name: string; width: number; height: number } }) {
  const [width, setWidth] = useState(String(display.width));
  const [height, setHeight] = useState(String(display.height));
  const commit = () => useCanopy.getState().resizeDisplay(display.id, Number(width), Number(height));
  const onKey = (event: { key: string }) => {
    if (event.key === "Enter") commit();
  };
  return (
    <>
      <input aria-label={`${display.name} width`} value={width} onChange={(event) => setWidth(event.target.value)} onKeyDown={onKey} onBlur={commit} className="h-11 w-24 rounded-lg border border-line bg-bg px-3 text-sm" />
      <input aria-label={`${display.name} height`} value={height} onChange={(event) => setHeight(event.target.value)} onKeyDown={onKey} onBlur={commit} className="h-11 w-24 rounded-lg border border-line bg-bg px-3 text-sm" />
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
        className="h-11 rounded-lg border border-line bg-bg px-2 text-sm"
      >
        <option value="">Preset</option>
        <option value="1920x1080">16:9</option>
        <option value="1440x900">16:10</option>
        <option value="1600x1200">4:3</option>
      </select>
      <Button
        onClick={() => {
          const w = window.screen?.width || window.innerWidth;
          const h = window.screen?.height || window.innerHeight;
          setWidth(String(w));
          setHeight(String(h));
          useCanopy.getState().resizeDisplay(display.id, w, h);
        }}
      >
        Detect this screen
      </Button>
    </>
  );
}

export function OptionsPanel() {
  const displays = useCanopy((state) => state.displays);
  const displayId = useCanopy((state) => state.displayId);
  const wallpaper = useCanopy((state) => state.wallpaper);
  const snap = useCanopy((state) => state.snap);
  const startHidden = useCanopy((state) => state.startHidden);
  const autoStart = useCanopy((state) => state.autoStart);
  const iconSize = useCanopy((state) => state.iconSize);
  const searchWidget = useCanopy((state) => state.searchWidget);
  const keysOn = useCanopy((state) => state.keysOn);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  return (
    <div className="grid gap-6 px-4 pb-6">
      <section className="grid gap-2">
        <h2 className="text-xs tracking-wide text-muted uppercase">Look</h2>
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
          <span>Wallpaper</span>
          <select aria-label="Wallpaper" value={wallpaper === "plain" ? "plain" : "desktop"} onChange={(event) => useCanopy.getState().setWallpaper(event.target.value === "plain" ? "plain" : "grove")} className="h-11 rounded-lg border border-line bg-bg px-2 text-sm">
            <option value="desktop">Picture</option>
            <option value="plain">Plain</option>
          </select>
        </label>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm">
          <span>Icons</span>
          <div className="flex gap-1" role="group" aria-label="Icon size">
            {(["small", "medium", "large"] as const).map((size) => (
              <button
                key={size}
                type="button"
                aria-pressed={iconSize === size}
                className={(iconSize === size ? "bg-fg text-bg " : "border border-line ") + "h-11 rounded-full px-3 capitalize"}
                onClick={() => useCanopy.getState().setIconSize(size)}
              >
                {size}
              </button>
            ))}
          </div>
        </div>
        <label className="flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm">
          <span>Picture</span>
          <input
            aria-label="Desktop background"
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              const url = URL.createObjectURL(file);
              document.documentElement.style.setProperty("--desk-image", `url(${url})`);
              useCanopy.getState().setWallpaper("grove");
            }}
            className="max-w-full text-sm text-fg"
          />
        </label>
      </section>
      <section className="grid gap-2">
        <h2 className="text-xs tracking-wide text-muted uppercase">Behavior</h2>
        <Switch checked={startHidden} label="Hide fences on open" onClick={() => useCanopy.getState().setStartHidden(!startHidden)} />
        <Switch
          checked={autoStart}
          label="Start with Windows"
          onClick={() => {
            const next = !autoStart;
            useCanopy.getState().setAutoStart(next);
            void registerAutoStart(next).then(
              (message) => useCanopy.setState({ status: message }),
              () => useCanopy.setState({ status: "Could not change Windows startup." }),
            );
          }}
        />
        <Switch checked={searchWidget} label="Search on desktop" onClick={() => useCanopy.getState().setSearchWidget(!searchWidget)} />
        <Switch checked={keysOn} label="Shortcuts" onClick={() => useCanopy.getState().setKeysOn(!keysOn)} />
        {keysOn && (
          <ul className="grid gap-1 text-sm text-muted">
            <li>N new portal</li>
            <li>P new shelf</li>
            <li>H hide or show fences</li>
            <li>O open Arbor</li>
            <li>1–9 switch page</li>
          </ul>
        )}
        <div className="flex min-h-11 items-center justify-between gap-3">
          <span className="text-sm">Snap fences to a grid</span>
          <Button onClick={() => useCanopy.getState().toggleSnap()} aria-pressed={snap}>
            <Magnet className="size-4" />
            {snap ? "Snap" : "Free"}
          </Button>
        </div>
        <Button onClick={() => useCanopy.getState().ask("reset")}>Restore sample</Button>
      </section>
      <section className="grid gap-2">
        <h2 className="text-xs tracking-wide text-muted uppercase">Displays</h2>
        <nav className="flex flex-wrap items-center gap-2" aria-label="Displays">
          {displays.map((display) => (
            <button
              key={display.id}
              type="button"
              className={
                display.id === displayId
                  ? "h-11 rounded-full bg-fg px-3 text-sm text-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "h-11 rounded-full border border-line px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              }
              onClick={() => useCanopy.getState().setDisplay(display.id)}
            >
              {display.name}
            </button>
          ))}
          <IconButton aria-label="Add display" onClick={() => useCanopy.getState().addDisplay()}>
            <Plus className="size-4" />
          </IconButton>
        </nav>
        <ul className="grid gap-3">
          {displays.map((display) => (
            <li key={display.id} className="grid gap-2 rounded-xl border border-line p-2">
              <div className="flex items-center gap-2">
                <input aria-label={`${display.name} name`} value={display.name} onChange={(event) => useCanopy.getState().renameDisplay(display.id, event.target.value)} className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-sm" />
                <IconButton aria-label={`Delete ${display.name}`} disabled={displays.length < 2} onClick={() => setPendingDelete(display.id)}>
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <DisplaySize display={display} />
              </div>
              {pendingDelete === display.id && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">Move its fences, then delete?</span>
                  <Button tone="danger" onClick={() => { useCanopy.getState().removeDisplay(display.id); setPendingDelete(null); }}>Delete</Button>
                  <Button onClick={() => setPendingDelete(null)}>Cancel</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
