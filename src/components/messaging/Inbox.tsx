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
import { BRANDS, brandLabel, Notice, shortTime, useLoad } from "./shared";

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

const toggle = (on: boolean) =>
  cn(
    "inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
    on ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
  );

/** WhatsApp and email each have their own page, and this draws either one. */
export function Inbox({ brands, channel }: { brands: string[]; channel: "WHATSAPP" | "EMAIL" }) {
  const email = channel === "EMAIL";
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
    const t = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);

  const query = React.useMemo(() => {
    const q = new URLSearchParams({ channel });
    if (filter) q.set("filter", filter);
    if (brand) q.set("business", brand);
    if (search) q.set("search", search);
    return q.toString();
  }, [channel, filter, brand, search]);
  const load = React.useCallback((signal: AbortSignal) => api<Page>("GET", `/conversations?${query}`, undefined, signal), [query]);
  // An open chat asks for its own messages, so the list can ask less often. Each question counts towards the hosting plan
  const { data, error, reload } = useLoad(load, openId ? 10_000 : 5_000, `conversations?${query}`);

  const extra = older?.key === query ? older : undefined;
  /** Deleted chats, by the time of their newest message. A newer message brings the chat back */
  const [gone, setGone] = React.useState<Record<string, string>>({});
  const rows = React.useMemo(() => {
    const seen = new Set<string>();
    return [...(data?.conversations ?? []), ...(extra?.rows ?? [])].filter((r) => gone[r.id] !== String(r.at) && !seen.has(r.id) && seen.add(r.id));
  }, [data, extra, gone]);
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
  const onDeleted = (work: Promise<boolean>) => {
    const row = rows.find((r) => r.id === openId);
    if (row) {
      setGone((g) => ({ ...g, [row.id]: String(row.at) }));
      void work.then((ok) => !ok && setGone((g) => Object.fromEntries(Object.entries(g).filter(([id]) => id !== row.id))));
    }
    open();
  };
  const filtering = Boolean(filter || brand || search);

  return (
    <div className="flex h-[calc(100dvh-var(--header-height)-7.5rem)] min-h-[480px] overflow-hidden rounded-xl border border-border bg-card shadow-xs md:h-[calc(100dvh-var(--header-height)-4rem)]">
      <section aria-label="Chats" className={cn("w-full flex-col border-border lg:flex lg:w-88 lg:shrink-0 lg:border-r", openId ? "hidden" : "flex")}>
        <div className="space-y-3 border-b border-border p-4">
          <div className="flex min-h-10 items-center justify-between gap-2">
            <h1 className="text-xl font-semibold text-foreground">{email ? "Email" : "WhatsApp"}</h1>
            {!email && data && data.unreadTotal > 0 && <span className="text-sm font-medium text-foreground">{data.unreadTotal} unread</span>}
            <nav aria-label="Switch inbox" className="inline-flex rounded-lg bg-muted p-1 md:hidden">
              <Link href="/messages" className={toggle(!email)} aria-current={!email ? "page" : undefined}>WhatsApp</Link>
              <Link href="/messages/email" className={toggle(email)} aria-current={email ? "page" : undefined}>Email</Link>
            </nav>
          </div>
          <div className="relative">
            <MagnifyingGlass size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <label htmlFor="inbox-search" className="sr-only">Search</label>
            <Input id="inbox-search" type="search" className="h-11 pl-9" placeholder={email ? "Name or email address" : "Name or phone number"} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
          {!email && (
            <div role="group" aria-label="Show" className="grid grid-cols-3 rounded-lg bg-muted p-1">
              {FILTERS.map((f) => (
                <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)} className={toggle(filter === f.value)}>
                  {f.label}
                </button>
              ))}
            </div>
          )}
          {brands.length > 1 && (
            <select aria-label="Brand" value={brand} onChange={(e) => setBrand(e.target.value)} className={cn(selectClass, "h-11")}>
              <option value="">All brands</option>
              {BRANDS.filter((b) => brands.includes(b.value)).map((b) => (
                <option key={b.value} value={b.value}>{b.label}</option>
              ))}
            </select>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {error && <div className="p-3"><Notice tone="error">{error}</Notice></div>}
          {!data ? (
            !error && <div className="space-y-3 p-4" aria-label="Loading chats">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
          ) : rows.length === 0 ? (
            <div className="space-y-3 p-6 text-center text-sm text-muted-foreground">
              {filtering ? (
                <>
                  <p>{filter === "unread" && !brand && !search ? "You have read everything." : filter === "waiting" && !brand && !search ? "Nobody is waiting for a reply." : "Nothing matches."}</p>
                  <Button variant="outline" onClick={() => { setFilter(""); setBrand(""); setTyped(""); }}>Show all</Button>
                </>
              ) : (
                <>
                  <p>{email ? "No emails sent yet. Open a lead and choose Email to write the first one." : "No chats yet. Open a lead and choose WhatsApp to send the first message."}</p>
                  <Button asChild variant="outline"><Link href="/pipeline">Open pipeline</Link></Button>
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
                    <span className="flex w-full items-baseline gap-3">
                      <span className={cn("min-w-0 flex-1 truncate text-sm text-foreground", r.unread ? "font-semibold" : "font-medium")}>{r.name}</span>
                      <span className={cn("shrink-0 text-xs", r.unread ? "font-semibold text-foreground" : "text-muted-foreground")}>{shortTime(r.at)}</span>
                    </span>
                    <span className="flex w-full items-center gap-3">
                      <span className={cn("min-w-0 flex-1 truncate text-sm", r.unread ? "font-medium text-foreground" : "text-muted-foreground")}>
                        {!email && r.direction === "OUTBOUND" ? "You: " : ""}
                        {r.preview || "No messages"}
                      </span>
                      {r.unread > 0 ? (
                        <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground" aria-label={`${r.unread} unread`}>{r.unread}</span>
                      ) : (
                        !brand && brands.length > 1 && <span className="shrink-0 text-xs text-muted-foreground">{brandLabel(r.business)}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {olderError && <div className="p-3"><Notice tone="error">{olderError}</Notice></div>}
          {more && rows.length > 0 && <div className="p-3 text-center"><Button variant="outline" onClick={loadOlder}>Show older</Button></div>}
        </div>
      </section>

      <section aria-label="Chat" className={cn("min-w-0 flex-1 lg:block", openId ? "block" : "hidden")}>
        {openId ? (
          <ConversationPanel key={openId} source={{ conversationId: openId }} onBack={() => open()} onChanged={onChanged} onDeleted={onDeleted} />
        ) : (
          <div className="grid h-full place-items-center bg-background p-8 text-center text-sm text-muted-foreground">
            <p>{email ? "Choose a person to see the emails sent to them." : "Choose a chat to read and answer it."}</p>
          </div>
        )}
      </section>
    </div>
  );
}
