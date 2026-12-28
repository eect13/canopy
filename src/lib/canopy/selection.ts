export function toggleSelect(
  current: string[],
  anchor: string | null,
  clicked: string,
  ordered: string[],
  opts: { ctrl: boolean; shift: boolean },
): { selected: string[]; anchor: string | null } {
  if (opts.shift && anchor && ordered.includes(anchor) && ordered.includes(clicked)) {
    const a = ordered.indexOf(anchor);
    const b = ordered.indexOf(clicked);
    const [start, end] = a <= b ? [a, b] : [b, a];
    const range = ordered.slice(start, end + 1);
    if (opts.ctrl) {
      const merged = Array.from(new Set([...current, ...range]));
      return { selected: merged, anchor };
    }
    return { selected: range, anchor };
  }
  if (opts.ctrl) {
    const exists = current.includes(clicked);
    const next = exists ? current.filter((id) => id !== clicked) : [...current, clicked];
    return { selected: next, anchor: clicked };
  }
  return { selected: [clicked], anchor: clicked };
}

export function moveGridSelection(
  ordered: string[],
  current: string | null,
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End",
  cols: number,
): string | null {
  if (ordered.length === 0) return null;
  if (key === "Home") return ordered[0];
  if (key === "End") return ordered[ordered.length - 1];
  const safeCols = Math.max(1, Math.floor(cols) || 1);
  const idx = current ? ordered.indexOf(current) : -1;
  if (idx < 0) {
    return key === "ArrowLeft" || key === "ArrowUp" ? ordered[ordered.length - 1] : ordered[0];
  }
  let nextIdx = idx;
  if (key === "ArrowLeft") nextIdx = Math.max(0, idx - 1);
  else if (key === "ArrowRight") nextIdx = Math.min(ordered.length - 1, idx + 1);
  else if (key === "ArrowUp") nextIdx = Math.max(0, idx - safeCols);
  else if (key === "ArrowDown") nextIdx = Math.min(ordered.length - 1, idx + safeCols);
  return ordered[nextIdx] ?? ordered[idx];
}
