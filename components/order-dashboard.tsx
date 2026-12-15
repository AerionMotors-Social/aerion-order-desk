import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function FilterPill({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex min-h-10 items-center rounded-full border px-4",
        active
          ? "border-accent bg-surface-2 text-accent"
          : "border-border-strong text-text-2 hover:text-text",
      )}
    >
      {children}
    </Link>
  );
}

export function Metric({
  label,
  value,
  note,
  variant,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  variant?: "attention" | "untracked";
}) {
  return (
    <div
      className={cn(
        "space-y-2 rounded-xl border bg-surface p-5",
        variant === "attention" && "border-accent",
        variant === "untracked" && "border-dashed border-border-dashed",
      )}
    >
      <p className="eyebrow">{label}</p>
      <p
        className={cn(
          "text-3xl font-medium tabular-nums",
          variant === "attention" && "text-accent",
        )}
      >
        {value}
      </p>
      {note && <div className="text-sm text-text-2">{note}</div>}
    </div>
  );
}

export function StatusChip({
  children,
  tone,
}: {
  children: ReactNode;
  tone?: "warning" | "paid";
}) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-1 text-xs whitespace-nowrap",
        tone === "warning"
          ? "bg-warn-bg text-warn-text"
          : tone === "paid"
            ? "bg-ok-bg text-ok-text"
            : "bg-surface-2 text-text-2",
      )}
    >
      {children}
    </span>
  );
}
