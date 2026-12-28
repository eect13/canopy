import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";

export type ContextMenuItem =
  | {
      type: "item";
      label: string;
      onSelect: () => void;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
    }
  | { type: "separator" }
  | { type: "label"; text: string };

export function ContextMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad));
    setPos({ left, top });
  }, [x, y, items.length]);

  useEffect(() => {
    const first = ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    first?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current?.contains(event.target as Node)) return;
      onClose();
    };
    const onContextMenu = (event: MouseEvent) => {
      if (ref.current?.contains(event.target as Node)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    const timer = window.setTimeout(() => {
      window.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("contextmenu", onContextMenu);
    }, 0);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  function onMenuKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    if (buttons.length === 0) return;
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      buttons[(idx + 1) % buttons.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      buttons[(idx - 1 + buttons.length) % buttons.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      buttons[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      buttons[buttons.length - 1]?.focus();
    }
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      onKeyDown={onMenuKey}
      onContextMenu={(event) => event.preventDefault()}
      style={{ left: pos.left, top: pos.top }}
      className="fixed z-[80] grid min-w-48 max-w-64 gap-0.5 rounded-lg border border-line bg-bg/98 p-1 text-sm shadow-2xl backdrop-blur-md"
    >
      {items.map((entry, idx) => {
        if (entry.type === "separator") {
          return <div key={`sep-${idx}`} className="mx-2 my-1 h-px bg-line" />;
        }
        if (entry.type === "label") {
          return (
            <p key={`lbl-${idx}`} className="px-2.5 pt-1.5 pb-0.5 text-[10px] font-medium tracking-wider text-muted uppercase">
              {entry.text}
            </p>
          );
        }
        return (
          <button
            key={`${entry.label}-${idx}`}
            type="button"
            role={entry.checked === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={entry.checked}
            disabled={entry.disabled}
            onClick={() => {
              entry.onSelect();
              onClose();
            }}
            className={
              "flex min-h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none disabled:opacity-40 disabled:hover:bg-transparent " +
              (entry.danger ? "text-danger" : "text-fg")
            }
          >
            <span className="grid size-3.5 shrink-0 place-items-center">
              {entry.checked ? <Check className="size-3.5 text-accent" /> : null}
            </span>
            <span className="min-w-0 flex-1 truncate">{entry.label}</span>
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
