import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Trash2 } from "lucide-react";
import { useRecycleBinInfo } from "@/lib/canopy/recycleBin";
import { useCanopy } from "@/lib/canopy/store";
import type { Display } from "@/lib/canopy/types";
import { emptyRecycleBin, openRecycleBin, runningInWindowsApp } from "@/lib/canopy/windows";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";

export function RecycleBinTile({
  display,
  scale = 1,
  liveDesktop = false,
}: {
  display: Display;
  scale?: number;
  liveDesktop?: boolean;
}) {
  const isWindows = runningInWindowsApp();
  const recycleBinAt = useCanopy((state) => state.recycleBinAt);
  const iconSize = useCanopy((state) => state.iconSize);
  const singleClickOpen = useCanopy((state) => state.singleClickOpen);
  const info = useRecycleBinInfo();
  const [selected, setSelected] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const tileRef = useRef<HTMLDivElement>(null);

  const tileW = iconSize === "small" ? 72 : iconSize === "large" ? 108 : 88;
  const tileH = iconSize === "small" ? 80 : iconSize === "large" ? 112 : 96;
  const widthCls = iconSize === "small" ? "w-[72px]" : iconSize === "large" ? "w-[108px]" : "w-[88px]";
  const imgBox = iconSize === "small" ? "size-8" : iconSize === "large" ? "size-14" : "size-11";
  const glyphBox = iconSize === "small" ? "size-7" : iconSize === "large" ? "size-11" : "size-9";

  useEffect(() => {
    const el = tileRef.current;
    if (!el) return;
    const obs = new MutationObserver(() => {
      setDropActive(el.getAttribute("data-drop-active") === "true");
    });
    obs.observe(el, { attributes: true, attributeFilter: ["data-drop-active"] });
    return () => obs.disconnect();
  }, []);

  function openBin() {
    if (!isWindows) {
      useCanopy.setState({ status: "Recycle Bin opens inside the Windows app." });
      return;
    }
    void openRecycleBin().catch((err: unknown) => {
      useCanopy.setState({ status: err instanceof Error ? err.message : "Could not open Recycle Bin." });
    });
  }

  function handleEmpty() {
    if (!isWindows) return;
    void emptyRecycleBin().then(
      (emptied) => {
        if (emptied) {
          useCanopy.getState().bumpDisk();
          useCanopy.setState({ status: "Recycle Bin emptied." });
        }
      },
      (err: unknown) => {
        useCanopy.setState({ status: err instanceof Error ? err.message : "Could not empty Recycle Bin." });
      },
    );
  }

  function startDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.stopPropagation();
    const rect = tileRef.current?.getBoundingClientRect();
    const parentRect = tileRef.current?.parentElement?.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = recycleBinAt?.x ?? (rect && parentRect ? (rect.left - parentRect.left) / scale : Math.max(0, display.width - tileW - 16));
    const originY = recycleBinAt?.y ?? (rect && parentRect ? (rect.top - parentRect.top) / scale : Math.max(0, display.height - tileH - 16));
    dragged.current = false;
    let rafId: number | null = null;
    let latestEv: PointerEvent | null = null;

    const hitAppsFence = (clientX: number, clientY: number): string | null => {
      if (tileRef.current) tileRef.current.style.pointerEvents = "none";
      const under = document.elementFromPoint(clientX, clientY);
      if (tileRef.current) tileRef.current.style.pointerEvents = "";
      const targetEl = under?.closest("[data-place-id]");
      const targetPlaceId = targetEl?.getAttribute("data-place-id");
      const targetKind = targetEl?.getAttribute("data-place-kind");
      return targetPlaceId && targetKind === "apps" ? targetPlaceId : null;
    };

    const flush = () => {
      rafId = null;
      const ev = latestEv;
      if (!ev) return;
      const nx = Math.max(0, Math.min(Math.max(0, display.width - tileW), originX + (ev.clientX - startX) / scale));
      const ny = Math.max(0, Math.min(Math.max(0, display.height - tileH), originY + (ev.clientY - startY) / scale));
      useCanopy.getState().setRecycleBinAt({ x: nx, y: ny }, false);
      useCanopy.getState().setDropTarget(hitAppsFence(ev.clientX, ev.clientY));
    };

    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
      dragged.current = true;
      latestEv = ev;
      if (rafId === null) rafId = window.requestAnimationFrame(flush);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      useCanopy.getState().setDropTarget(null);
      if (!dragged.current) return;
      const targetPlaceId = hitAppsFence(ev.clientX, ev.clientY);
      if (targetPlaceId) {
        useCanopy.getState().moveRecycleBinToFence(targetPlaceId);
        return;
      }
      const nx = Math.max(0, Math.min(Math.max(0, display.width - tileW), originX + (ev.clientX - startX) / scale));
      const ny = Math.max(0, Math.min(Math.max(0, display.height - tileH), originY + (ev.clientY - startY) / scale));
      useCanopy.getState().setRecycleBinAt({ x: nx, y: ny }, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  const menuItems: ContextMenuItem[] = ctxMenu
    ? (() => {
        const s = useCanopy.getState();
        const cur = s.pages.find((p) => p.id === s.pageId) ?? s.pages[0];
        const appFences = (cur?.places ?? []).filter((p) => p.kind === "apps");
        return [
          { type: "item", label: "Open Recycle Bin", onSelect: openBin },
          {
            type: "item",
            label: "Empty Recycle Bin",
            disabled: !isWindows || info.items === 0,
            onSelect: handleEmpty,
          },
          ...(appFences.length > 0
            ? [
                { type: "separator" as const },
                ...appFences.map((fence) => ({
                  type: "item" as const,
                  label: `Move into ${fence.title}`,
                  onSelect: () => useCanopy.getState().moveRecycleBinToFence(fence.id),
                })),
              ]
            : []),
          { type: "separator" },
          {
            type: "item",
            label: "Hide Recycle Bin",
            onSelect: () => useCanopy.getState().setShowRecycleBin(false),
          },
        ] as ContextMenuItem[];
      })()
    : [];

  const posStyle = recycleBinAt
    ? { left: recycleBinAt.x, top: recycleBinAt.y }
    : liveDesktop
      ? { right: 20, bottom: 20 }
      : { right: 20, bottom: 20 };

  return (
    <div
      ref={tileRef}
      data-recycle-bin="true"
      className={`absolute z-[5] ${widthCls} ` + (dropActive ? "scale-105 " : "")}
      style={posStyle}
    >
      <button
        type="button"
        onPointerDown={startDrag}
        onClick={(event) => {
          if (dragged.current) return;
          event.stopPropagation();
          setSelected(true);
          if (singleClickOpen) openBin();
        }}
        onBlur={() => setSelected(false)}
        onDoubleClick={(event) => {
          event.stopPropagation();
          if (!singleClickOpen) openBin();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            openBin();
          }
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setSelected(true);
          setCtxMenu({ x: event.clientX, y: event.clientY });
        }}
        title={info.items > 0 ? `Recycle Bin (${info.items} ${info.items === 1 ? "item" : "items"})` : "Recycle Bin (Empty)"}
        className={
          "flex w-full flex-col items-center gap-1 rounded-lg px-1.5 py-2 text-center transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-accent " +
          (selected ? "bg-accent/20 ring-1 ring-accent/60 " : "") +
          (dropActive ? "bg-accent/30 ring-2 ring-accent " : "")
        }
      >
        {info.icon ? (
          <img src={info.icon} alt="" draggable={false} className={`${imgBox} shrink-0 object-contain select-none`} />
        ) : (
          <span className={`grid ${imgBox} shrink-0 place-items-center text-fg/80 drop-shadow`}>
            <Trash2 className={glyphBox} strokeWidth={1.5} />
          </span>
        )}
        <span className="w-full text-[11px] leading-tight text-fg/95 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
          Recycle Bin
        </span>
        {info.items > 0 && (
          <span className="rounded-full bg-bg/75 px-1.5 py-0.5 text-[10px] leading-none text-accent backdrop-blur-xs">
            {info.items}
          </span>
        )}
      </button>

      {ctxMenu && <ContextMenu x={ctxMenu.x} y={ctxMenu.y} items={menuItems} onClose={() => setCtxMenu(null)} />}
    </div>
  );
}
