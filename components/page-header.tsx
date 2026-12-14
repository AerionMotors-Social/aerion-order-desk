import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  actions,
}: {
  eyebrow: string;
  title: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-2">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="text-[32px]/tight font-medium tracking-[0.02em]">
          {title}
        </h1>
      </div>
      {actions}
    </header>
  );
}
