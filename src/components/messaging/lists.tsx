"use client";

import * as React from "react";
import { MagnifyingGlass } from "@phosphor-icons/react";
import type { CampaignCounts } from "@/lib/messaging/campaign-counts";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** The parts shared by the Bulk messages, Follow-ups and Templates lists. */

/** Keeps the last answer on screen while the next one loads, so a filter or page change never blanks the list. */
export function useKept<T>(data: T | undefined): T | undefined {
  const [kept, setKept] = React.useState(data);
  if (data !== undefined && data !== kept) setKept(data);
  return data ?? kept;
}

/** The text typed in a search box, a moment after the person stops typing. */
export function useSettled(typed: string): string {
  const [settled, setSettled] = React.useState(typed.trim());
  React.useEffect(() => {
    const t = setTimeout(() => setSettled(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);
  return settled;
}

/** The page belongs to the filters it was chosen under, so changing a filter goes back to page 1. */
export function usePage(filters: string): [number, (page: number) => void] {
  const [state, setState] = React.useState({ filters, page: 1 });
  return [state.filters === filters ? state.page : 1, (page) => setState({ filters, page })];
}

export function SearchBox({ id, label, placeholder, value, onChange }: { id: string; label: string; placeholder: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative min-w-0 basis-full sm:flex-1 sm:basis-64">
      <MagnifyingGlass size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <label htmlFor={id} className="sr-only">{label}</label>
      <Input id={id} type="search" className="h-11 pl-9" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function FilterTabs<K extends string>({ label, tabs, value, onChange }: { label: string; tabs: { key: K; label: string; count?: number | string }[]; value: K; onChange: (key: K) => void }) {
  return (
    <div role="group" aria-label={label} className="flex overflow-x-auto border-b border-border px-2 [scrollbar-width:none]">
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <button
            key={t.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(t.key)}
            className={cn("flex h-12 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40", on ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t.label} {t.count !== undefined && <span className={cn("tabular-nums", on ? "text-foreground" : "font-normal")}>{typeof t.count === "number" ? t.count.toLocaleString("en-IN") : t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export const ListSkeleton = () => (
  <div className="space-y-4 p-4" aria-busy="true" aria-label="Loading">
    {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
  </div>
);

export const ListEmpty = ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => (
  <div className="space-y-3 px-4 py-14 text-center text-sm text-muted-foreground">
    <p>{children}</p>
    {action}
  </div>
);

/** "Delivered" includes read and "sent" includes both, so each part here is only what the next one does not hold. */
export const resultParts = (c: CampaignCounts) => [
  { key: "read", label: "Read", n: c.read, color: "bg-success" },
  { key: "delivered", label: "Delivered, not read", n: c.delivered - c.read, color: "bg-success/50" },
  { key: "sent", label: "Sent, not delivered yet", n: c.sent - c.delivered, color: "bg-info/50" },
  { key: "failed", label: "Not sent", n: c.failed + c.unconfirmed, color: "bg-destructive" },
  { key: "waiting", label: "Waiting", n: c.waiting, color: "bg-muted-foreground/30" },
  { key: "cancelled", label: "Cancelled", n: c.cancelled, color: "bg-muted-foreground/70" },
];

export function ResultsBar({ counts, className }: { counts: CampaignCounts; className?: string }) {
  const parts = resultParts(counts).filter((p) => p.n > 0);
  return (
    <div role="img" aria-label={parts.map((p) => `${p.label}: ${p.n}`).join(", ") || "No results yet"} className={cn("flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted", className)}>
      {parts.map((p) => <span key={p.key} className={p.color} style={{ flexGrow: p.n, flexBasis: 2 }} />)}
    </div>
  );
}
