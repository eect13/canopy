import { X } from "lucide-react";
import { formatBytes, formatDay } from "@/lib/canopy/format";
import { useCanopy } from "@/lib/canopy/store";
import { nodeById, pathOf } from "@/lib/canopy/vfs";
import { Button, IconButton } from "./ui";

export function Inspector() {
  const selectedId = useCanopy((state) => state.selectedId);
  const nodes = useCanopy((state) => state.nodes);
  const node = selectedId ? nodeById(nodes, selectedId) : undefined;
  if (!node || node.kind !== "file") return null;
  return (
    <aside className="pointer-events-auto fixed bottom-16 left-1/2 z-30 w-[min(24rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-md border border-line bg-bg/90 p-3 shadow-lg backdrop-blur-md">
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{node.name}</h2>
        <IconButton aria-label="Close file" className="size-8 border-0" onClick={() => useCanopy.getState().select(null)}>
          <X className="size-4" />
        </IconButton>
      </div>
      <p className="mt-1 truncate text-xs text-muted">{pathOf(nodes, node.id)}</p>
      <p className="mt-2 text-sm">
        {formatBytes(node.size)} · {formatDay(node.mtime)}
      </p>
      {node.text ? <p className="mt-2 text-sm">{node.text}</p> : null}
      <Button className="mt-3" onClick={() => useCanopy.getState().pinNode(node.id)}>
        Pin to shelf
      </Button>
    </aside>
  );
}
