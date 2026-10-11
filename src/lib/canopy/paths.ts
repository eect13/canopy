export function isDiskPath(value: string): boolean {
  const path = value.trim();
  return /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith("\\\\") || path.startsWith("/");
}

export function joinDisk(dir: string, name: string): string {
  const slash = dir.includes("\\") ? "\\" : "/";
  return dir.replace(/[\\/]+$/, "") + slash + name;
}

export function parentDiskPath(value: string): string | null {
  const trimmed = value.trim().replace(/[\\/]+$/, "");
  const index = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  if (index < 0) return null;
  const head = trimmed.slice(0, index);
  if (/^[a-zA-Z]:$/.test(head)) return head + "\\";
  if (!head) return null;
  if (head.startsWith("\\\\") && !head.slice(2).includes("\\")) return null;
  return head;
}
