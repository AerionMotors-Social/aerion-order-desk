"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Wordmark } from "@/components/wordmark";

const navigation = [
  { href: "/", label: "Overview" },
  { href: "/orders", label: "Orders and payments" },
  { href: "/custom", label: "Custom order tracker" },
  { href: "/cmf", label: "CMF demand" },
  { href: "/kit", label: "Welcome kit and handover" },
  { href: "/orders/profile", label: "Order profiles" },
];

export function Sidebar({ lastSync }: { lastSync?: string }) {
  const path = usePathname();

  return (
    <aside className="flex flex-col gap-6 border-b px-5 py-6 lg:w-[248px] lg:shrink-0 lg:gap-8 lg:border-r lg:border-b-0 lg:py-8">
      <div className="px-3">
        <Wordmark />
      </div>
      <nav
        aria-label="Dashboard"
        className="grid gap-1 sm:grid-cols-2 lg:grid-cols-1"
      >
        {navigation.map(({ href, label }) => {
          const isProfile = href === "/orders/profile";
          const active = isProfile
            ? path.startsWith("/orders/")
            : path === href;

          return (
            <Link
              key={href}
              href={isProfile && active ? path : href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-sm px-3 text-text-2 hover:bg-surface-2 hover:text-text",
                active && "bg-surface-2 font-medium text-text",
              )}
            >
              <span
                aria-hidden="true"
                className={cn("size-1.5 rounded-full", active && "bg-accent")}
              />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto border-t px-3 pt-4 text-xs/5 text-text-3">
        <p>Phase 1 · Purchase and onboarding</p>
        <p>Last sync {lastSync ?? "—"}</p>
      </div>
    </aside>
  );
}
