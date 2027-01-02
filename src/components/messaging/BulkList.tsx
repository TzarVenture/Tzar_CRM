"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CaretRight, Plus } from "@phosphor-icons/react";
import type { CampaignCounts } from "@/lib/messaging/campaign-counts";
import { campaignStateOf, type CampaignState } from "@/lib/messaging/campaign-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-field";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { cn } from "@/lib/utils";
import { api } from "./api";
import { FilterTabs, ListEmpty, ListSkeleton, ResultsBar, SearchBox, useKept, usePage, useSettled } from "./lists";
import { brandLabel, ChannelIcon, channelLabel, longTime, Notice, useLoad } from "./shared";
import { useBrands } from "./Templates";

export interface CampaignRow {
  _id: string;
  name: string;
  business: string;
  channel: "WHATSAPP" | "EMAIL";
  title: string;
  preview: string;
  status: "ACTIVE" | "PAUSED" | "CANCELLED";
  pausedReason?: string;
  recipientCount: number;
  skipped?: { invalid: number; optedOut: number; duplicate: number };
  scheduledAt: string;
  createdAt: string;
  createdByName: string;
  counts: CampaignCounts;
}
interface CampaignPage {
  total: number;
  states: Record<CampaignState, number>;
  campaigns: CampaignRow[];
}

const STATES: { key: CampaignState; label: string; variant: "success" | "warning" | "info" | "secondary" }[] = [
  { key: "sending", label: "Sending", variant: "info" },
  { key: "scheduled", label: "Scheduled", variant: "info" },
  { key: "paused", label: "Paused", variant: "warning" },
  { key: "finished", label: "Finished", variant: "success" },
  { key: "cancelled", label: "Cancelled", variant: "secondary" },
];

export const campaignState = (c: CampaignRow) => STATES.find((s) => s.key === campaignStateOf({ ...c, waiting: c.counts.waiting }))!;

const people = (n: number) => `${n.toLocaleString("en-IN")} ${n === 1 ? "person" : "people"}`;

/** "12 of 20 sent, 9 read", with what went wrong in red. */
function Results({ c }: { c: CampaignRow }) {
  const failed = c.counts.failed + c.counts.unconfirmed;
  return (
    <div className="space-y-1.5">
      <ResultsBar counts={c.counts} />
      <p className="text-muted-foreground">
        {c.counts.sent || failed ? `${c.counts.sent} of ${c.recipientCount} sent, ${c.counts.read} read` : "Nothing sent yet"}
        {failed > 0 && <span className="text-destructive">, {failed} not sent</span>}
      </p>
    </div>
  );
}

export function BulkList() {
  const router = useRouter();
  const brands = useBrands();
  const [limit, setLimit] = React.useState(25);
  const [typed, setTyped] = React.useState("");
  const search = useSettled(typed);
  const [brand, setBrand] = React.useState("");
  const [state, setState] = React.useState<CampaignState | "">("");
  const filters = new URLSearchParams({ limit: String(limit), search, brand, state }).toString();
  const [page, setPage] = usePage(filters);

  const url = `/campaigns?page=${page}&${filters}`;
  const load = React.useCallback((signal: AbortSignal) => api<CampaignPage>("GET", url, undefined, signal), [url]);
  const { data: fresh, error, reload } = useLoad(load, 15_000, url);
  const data = useKept(fresh);
  const rows = data?.campaigns ?? [];
  const every = data ? Object.values(data.states).reduce((a, b) => a + b, 0) : undefined;
  const filtered = Boolean(search || brand || state);

  return (
    <div className="space-y-4">
      <PageHeader title="Bulk messages" actions={<Button asChild className="h-11"><Link href="/messages/bulk/new"><Plus size={18} /> New bulk message</Link></Button>} />

      <div className="flex flex-wrap gap-2">
        <SearchBox id="bulk-search" label="Search bulk messages" placeholder="Search by name" value={typed} onChange={setTyped} />
        {brands.length > 1 && (
          <Select aria-label="Brand" className="h-11 sm:w-44" value={brand} onChange={(e) => setBrand(e.target.value)}>
            <option value="">All brands</option>
            {brands.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </Select>
        )}
      </div>

      {error && <Notice tone="error" action={<Button size="sm" variant="outline" onClick={() => void reload()}>Try again</Button>}>{error}</Notice>}

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <FilterTabs label="Status" value={state} onChange={setState} tabs={[{ key: "", label: "All", count: every }, ...STATES.map((s) => ({ key: s.key, label: s.label, count: data?.states[s.key] }))]} />
        {!data ? (
          !error && <ListSkeleton />
        ) : rows.length === 0 ? (
          filtered ? (
            <ListEmpty action={<Button variant="outline" onClick={() => { setTyped(""); setBrand(""); setState(""); }}>Show all bulk messages</Button>}>No bulk messages match.</ListEmpty>
          ) : (
            <ListEmpty action={<Button asChild variant="outline"><Link href="/messages/bulk/new">Write the first one</Link></Button>}>No bulk messages yet. Send one WhatsApp or email message to many leads, and see who read it.</ListEmpty>
          )
        ) : (
          <div className={cn("transition-opacity", !fresh && "opacity-60")} aria-busy={!fresh}>
            <ul className="divide-y divide-border xl:hidden">
              {rows.map((c) => {
                const s = campaignState(c);
                return (
                  <li key={c._id}>
                    <Link href={`/messages/bulk/${c._id}`} className="block space-y-3 p-4 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40">
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block text-base font-semibold text-foreground [overflow-wrap:anywhere]">{c.name}</span>
                          <span className="mt-0.5 block text-muted-foreground">{brandLabel(c.business)} · {channelLabel(c.channel)} · {people(c.recipientCount)}</span>
                          <span className="mt-0.5 block text-muted-foreground first-letter:uppercase">{longTime(c.scheduledAt)}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1"><Badge variant={s.variant}>{s.label}</Badge><CaretRight size={18} className="text-muted-foreground" aria-hidden="true" /></span>
                      </span>
                      <Results c={c} />
                    </Link>
                  </li>
                );
              })}
            </ul>

            <table className="hidden w-full border-collapse text-left text-sm xl:table">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-3 pl-4 pr-3 font-medium">Name</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">Goes to</th>
                  <th className="px-3 py-3 font-medium">Results</th>
                  <th className="px-3 py-3 font-medium">Goes out</th>
                  <th className="w-12"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((c) => {
                  const s = campaignState(c);
                  return (
                    <tr key={c._id} className="cursor-pointer align-top hover:bg-muted" onClick={() => router.push(`/messages/bulk/${c._id}`)}>
                      <td className="max-w-80 py-3.5 pl-4 pr-3">
                        <Link href={`/messages/bulk/${c._id}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-foreground outline-none [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:ring-ring/40">{c.name}</Link>
                        <p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground"><ChannelIcon channel={c.channel} size={14} /> {brandLabel(c.business)}</p>
                      </td>
                      <td className="px-3 py-3.5"><Badge variant={s.variant}>{s.label}</Badge></td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-foreground">{people(c.recipientCount)}</td>
                      <td className="w-72 px-3 py-3.5"><Results c={c} /></td>
                      <td className="whitespace-nowrap px-3 py-3.5">
                        <p className="text-foreground first-letter:uppercase">{longTime(c.scheduledAt)}</p>
                        <p className="mt-0.5 text-muted-foreground">by {c.createdByName}</p>
                      </td>
                      <td className="py-3.5 pr-4"><CaretRight size={18} className="ml-auto text-muted-foreground" aria-hidden="true" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && data.total > 0 && <Pagination page={page} totalPages={Math.max(1, Math.ceil(data.total / limit))} total={data.total} pageSize={limit} onPageChange={setPage} onPageSizeChange={setLimit} label="bulk messages" />}
    </div>
  );
}
