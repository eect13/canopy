import type { ButtonHTMLAttributes, InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const tap = "transition-transform duration-150 ease-out active:not-disabled:scale-[0.96]";
const ring = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function Button({
  tone = "ghost",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "ghost" | "solid" | "danger" }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex h-11 items-center justify-center gap-2 rounded-full px-3 text-sm disabled:opacity-40",
        tap,
        ring,
        tone === "solid" && "bg-accent font-medium text-accent-ink",
        tone === "ghost" && "border border-line bg-transparent text-fg",
        tone === "danger" && "bg-danger font-medium text-accent-ink",
        className,
      )}
      {...props}
    />
  );
}

export function IconButton({ className, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex size-11 items-center justify-center rounded-xl border border-line bg-transparent text-fg",
        tap,
        ring,
        className,
      )}
      {...props}
    />
  );
}

export function Field({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-11 w-full rounded-lg border border-line bg-bg px-3 text-sm text-fg outline-none",
        ring,
        className,
      )}
      {...props}
    />
  );
}

export function Switch({
  checked,
  label,
  description,
  onClick,
}: {
  checked: boolean;
  label: string;
  description?: string;
  onClick: () => void;
}) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-3 py-1">
      <div className="min-w-0">
        <span className="block text-sm">{label}</span>
        {description && <span className="block text-xs text-muted">{description}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={"relative h-6 w-11 shrink-0 rounded-full transition-colors " + (checked ? "bg-accent" : "bg-line")}
        onClick={onClick}
      >
        <span className={"absolute top-0.5 left-0 size-5 rounded-full bg-fg transition-transform " + (checked ? "translate-x-[22px]" : "translate-x-0.5")} />
      </button>
    </div>
  );
}
