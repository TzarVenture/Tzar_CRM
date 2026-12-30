"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react";
import type { CampaignCounts } from "@/lib/messaging/campaign-counts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "./api";
import { brandLabel, ChannelIcon, longTime, Notice, useLoad } from "./shared";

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

export function campaignState(c: CampaignRow): { label: string; variant: "success" | "warning" | "info" | "secondary" } {
  if (c.status === "CANCELLED") return { label: "Cancelled", variant: "secondary" };
  if (c.status === "PAUSED") return { label: "Paused", variant: "warning" };
  if (!c.counts.waiting) return { label: "Finished", variant: "success" };
  return new Date(c.scheduledAt).getTime() > Date.now() ? { label: "Scheduled", variant: "info" } : { label: "Sending", variant: "info" };
}

export function BulkList() {
  const router = useRouter();
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(25);
  const [typed, setTyped] = React.useState("");
  const [search, setSearch] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => {
      setSearch(typed.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [typed]);

  const load = React.useCallback(
    (signal: AbortSignal) => api<{ total: number; campaigns: CampaignRow[] }>("GET", `/campaigns?page=${page}&limit=${limit}&search=${encodeURIComponent(search)}`, undefined, signal),
    [page, limit, search]
  );
  const { data, error, loading } = useLoad(load, 15_000);
  const rows = data?.campaigns ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bulk messages"
        description="Send one WhatsApp or email message to many leads, and see who received and read it."
        actions={
          <Button asChild className="h-11">
            <Link href="/messages/bulk/new"><Plus size={18} /> New bulk message</Link>
          </Button>
        }
      />
      <div className="relative max-w-sm">
        <MagnifyingGlass size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <label htmlFor="bulk-search" className="sr-only">Search bulk messages</label>
        <Input id="bulk-search" type="search" className="h-11 pl-9" placeholder="Search by name" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">People</TableHead>
              <TableHead className="text-right">Sent</TableHead>
              <TableHead className="text-right">Delivered</TableHead>
              <TableHead className="text-right">Read</TableHead>
              <TableHead className="text-right">Not sent</TableHead>
              <TableHead>Goes out</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && !data
              ? Array.from({ length: 4 }, (_, i) => (
                  <TableRow key={i}><TableCell colSpan={8}><Skeleton className="h-6 w-full" /></TableCell></TableRow>
                ))
              : rows.map((c) => {
                  const state = campaignState(c);
                  return (
                    <TableRow key={c._id} className="cursor-pointer" onClick={() => router.push(`/messages/bulk/${c._id}`)}>
                      <TableCell className="min-w-56">
                        <Link href={`/messages/bulk/${c._id}`} className="font-medium text-foreground underline-offset-4 hover:underline" onClick={(e) => e.stopPropagation()}>{c.name}</Link>
                        <span className="mt-0.5 flex items-center gap-1.5 text-muted-foreground"><ChannelIcon channel={c.channel} size={14} /> {brandLabel(c.business)}</span>
                      </TableCell>
                      <TableCell><Badge variant={state.variant}>{state.label}</Badge></TableCell>
                      <TableCell className="text-right tabular-nums">{c.recipientCount}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.counts.sent}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.counts.delivered}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.counts.read}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.counts.failed + c.counts.unconfirmed}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{longTime(c.scheduledAt)}</TableCell>
                    </TableRow>
                  );
                })}
            {data && rows.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-12 text-center text-muted-foreground">
                  {search ? (
                    <Button variant="outline" onClick={() => setTyped("")}>Nothing matches. Clear search</Button>
                  ) : (
                    "No bulk messages yet. Press New bulk message to send your first one."
                  )}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <Pagination page={page} totalPages={Math.max(1, Math.ceil((data?.total ?? 0) / limit))} total={data?.total ?? 0} pageSize={limit} onPageChange={setPage} onPageSizeChange={(n) => { setLimit(n); setPage(1); }} label="bulk messages" />
    </div>
  );
}
