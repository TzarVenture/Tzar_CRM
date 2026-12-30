"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { MagnifyingGlass } from "@phosphor-icons/react";
import type { ConversationRow } from "@/lib/messaging/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { selectClass } from "@/components/ui/form-field";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { api, errorText } from "./api";
import { ConversationPanel } from "./ConversationPanel";
import { BRANDS, brandLabel, ChannelIcon, Notice, shortTime, useLoad } from "./shared";

interface Page {
  conversations: ConversationRow[];
  more: boolean;
  unreadTotal: number;
}

const FILTERS = [
  { value: "", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "waiting", label: "Needs a reply" },
];

export function Inbox({ brands }: { brands: string[] }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const openId = params.get("c");
  const [filter, setFilter] = React.useState("");
  const [brand, setBrand] = React.useState("");
  const [typed, setTyped] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [older, setOlder] = React.useState<{ key: string; rows: ConversationRow[]; more: boolean }>();
  const [olderError, setOlderError] = React.useState<string>();

  React.useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);

  const query = React.useMemo(() => {
    const q = new URLSearchParams();
    if (filter) q.set("filter", filter);
    if (brand) q.set("business", brand);
    if (search) q.set("search", search);
    return q.toString();
  }, [filter, brand, search]);
  const load = React.useCallback((signal: AbortSignal) => api<Page>("GET", `/conversations?${query}`, undefined, signal), [query]);
  const { data, error, loading, reload } = useLoad(load, 10_000, `conversations?${query}`);

  const extra = older?.key === query ? older : undefined;
  const rows = React.useMemo(() => {
    const seen = new Set<string>();
    return [...(data?.conversations ?? []), ...(extra?.rows ?? [])].filter((r) => !seen.has(r.id) && seen.add(r.id));
  }, [data, extra]);
  const more = extra ? extra.more : data?.more;

  const loadOlder = async () => {
    const last = rows.at(-1)?.at;
    if (!last) return;
    try {
      const q = new URLSearchParams(query);
      q.set("before", last);
      const page = await api<Page>("GET", `/conversations?${q}`);
      setOlder({ key: query, rows: [...(extra?.rows ?? []), ...page.conversations], more: page.more });
      setOlderError(undefined);
    } catch (err) {
      setOlderError(errorText(err));
    }
  };

  // Changes the address without asking the server to build the page again
  const open = (id?: string) => window.history.pushState(null, "", id ? `${pathname}?c=${id}` : pathname);
  const onChanged = React.useCallback(() => void reload(), [reload]);
  const filtering = Boolean(filter || brand || search);

  return (
    <div className="flex h-[calc(100dvh-var(--header-height)-7.5rem)] min-h-[480px] overflow-hidden rounded-xl border border-border bg-card shadow-xs md:h-[calc(100dvh-var(--header-height)-4rem)]">
      <section aria-label="Conversations" className={cn("w-full flex-col border-border lg:flex lg:w-96 lg:shrink-0 lg:border-r", openId ? "hidden" : "flex")}>
        <div className="space-y-3 border-b border-border p-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <h1 className="text-lg font-semibold text-foreground">Inbox</h1>
            {data && data.unreadTotal > 0 && <span className="text-sm text-muted-foreground">{data.unreadTotal} unread</span>}
          </div>
          <div className="relative">
            <MagnifyingGlass size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <label htmlFor="inbox-search" className="sr-only">Search conversations</label>
            <Input id="inbox-search" type="search" className="pl-9" placeholder="Search name, phone or email" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Show" className="inline-flex rounded-lg bg-muted p-1">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    "h-9 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                    filter === f.value ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {brands.length > 1 && (
              <select aria-label="Brand" value={brand} onChange={(e) => setBrand(e.target.value)} className={cn(selectClass, "h-11 w-auto min-w-28 flex-1")}>
                <option value="">All brands</option>
                {BRANDS.filter((b) => brands.includes(b.value)).map((b) => (
                  <option key={b.value} value={b.value}>{b.label}</option>
                ))}
              </select>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {error && <div className="p-3"><Notice tone="error">{error}</Notice></div>}
          {loading && !data ? (
            <div className="space-y-3 p-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
          ) : rows.length === 0 && !error ? (
            <div className="space-y-3 p-6 text-center text-sm text-muted-foreground">
              {filtering ? (
                <>
                  <p>No conversations match.</p>
                  <Button variant="outline" size="sm" onClick={() => { setFilter(""); setBrand(""); setTyped(""); }}>Clear filters</Button>
                </>
              ) : (
                <>
                  <p>No conversations yet. Open a lead and press Message to send the first one. Replies appear here.</p>
                  <Button asChild variant="outline" size="sm"><Link href="/pipeline">Open pipeline</Link></Button>
                </>
              )}
            </div>
          ) : (
            <ul>
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => open(r.id)}
                    aria-current={openId === r.id ? "true" : undefined}
                    className={cn(
                      "flex w-full cursor-pointer flex-col gap-1 border-b border-border px-4 py-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40",
                      openId === r.id && "bg-muted"
                    )}
                  >
                    <span className="flex w-full items-center gap-2">
                      <ChannelIcon channel={r.channel} />
                      <span className={cn("min-w-0 flex-1 truncate text-sm text-foreground", r.unread ? "font-semibold" : "font-medium")}>{r.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{shortTime(r.at)}</span>
                    </span>
                    <span className="flex w-full items-center gap-2">
                      <span className={cn("min-w-0 flex-1 truncate text-sm", r.unread ? "font-medium text-foreground" : "text-muted-foreground")}>
                        {r.direction === "OUTBOUND" ? "You: " : ""}
                        {r.preview}
                      </span>
                      {r.unread > 0 ? (
                        <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground" aria-label={`${r.unread} unread`}>{r.unread}</span>
                      ) : (
                        <span className="shrink-0 text-xs text-muted-foreground">{brandLabel(r.business)}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {olderError && <div className="p-3"><Notice tone="error">{olderError}</Notice></div>}
          {more && rows.length > 0 && (
            <div className="p-3 text-center"><Button variant="outline" size="sm" onClick={loadOlder}>Show older</Button></div>
          )}
        </div>
      </section>

      <section aria-label="Conversation" className={cn("min-w-0 flex-1 lg:block", openId ? "block" : "hidden")}>
        {openId ? (
          <ConversationPanel key={openId} source={{ conversationId: openId }} onBack={() => open()} onChanged={onChanged} />
        ) : (
          <div className="grid h-full place-items-center p-8 text-center text-sm text-muted-foreground"><p>Choose a conversation to read and answer it.</p></div>
        )}
      </section>
    </div>
  );
}
