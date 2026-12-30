"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "@phosphor-icons/react";
import type { MessageStatus } from "@/models/Message";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { api, errorText } from "./api";
import { campaignState, type CampaignRow } from "./BulkList";
import { brandLabel, channelLabel, longTime, Notice, StatusMark, useLoad } from "./shared";

interface Detail {
  campaign: CampaignRow & { replied: number };
  total: number;
  recipients: { id: string; leadId?: string; name: string; contact: string; status: MessageStatus; reason?: string; at?: string }[];
}

export function BulkDetail({ id }: { id: string }) {
  const { notify } = useToast();
  const [show, setShow] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(25);
  const [confirming, setConfirming] = React.useState(false);
  const load = React.useCallback((signal: AbortSignal) => api<Detail>("GET", `/campaigns/${id}?show=${show}&page=${page}&limit=${limit}`, undefined, signal), [id, show, page, limit]);
  const { data, error, reload } = useLoad(load, 5000);

  const act = async (action: "pause" | "resume" | "cancel", done: string) => {
    try {
      await api("PATCH", `/campaigns/${id}`, { action });
      notify("success", done);
    } catch (err) {
      notify("error", errorText(err));
    }
    void reload();
  };

  if (!data) return error ? <Notice tone="error" action={<Button asChild size="sm" variant="outline"><Link href="/messages/bulk">Back to bulk messages</Link></Button>}>{error}</Notice> : <Skeleton className="h-96 w-full" />;
  const c = data.campaign;
  const state = campaignState(c);
  const s = c.skipped;
  const groups = [
    { key: "", label: "All", n: c.recipientCount },
    { key: "waiting", label: "Waiting", n: c.counts.waiting },
    { key: "sent", label: "Sent", n: c.counts.sent },
    { key: "delivered", label: "Delivered", n: c.counts.delivered },
    { key: "read", label: "Read", n: c.counts.read },
    { key: "failed", label: "Not sent", n: c.counts.failed + c.counts.unconfirmed },
    ...(c.counts.cancelled ? [{ key: "cancelled", label: "Cancelled", n: c.counts.cancelled }] : []),
  ];

  return (
    <div className="space-y-5">
      <Link href="/messages/bulk" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft size={16} /> Bulk messages</Link>
      <PageHeader
        title={c.name}
        description={`${brandLabel(c.business)}, ${channelLabel(c.channel)}, ${longTime(c.scheduledAt)}, by ${c.createdByName}`}
        actions={
          <>
            <Badge variant={state.variant}>{state.label}</Badge>
            {c.status === "ACTIVE" && c.counts.waiting > 0 && <Button variant="outline" className="h-11" onClick={() => act("pause", "Paused")}>Pause</Button>}
            {c.status === "PAUSED" && <Button className="h-11" onClick={() => act("resume", "Sending again")}>Resume</Button>}
            {c.status !== "CANCELLED" && c.counts.waiting > 0 && <Button variant="outline" className="h-11 text-destructive" onClick={() => setConfirming(true)}>Cancel message</Button>}
          </>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      {c.status === "PAUSED" && c.pausedReason && <Notice tone="warning">{c.pausedReason}.</Notice>}
      <div className="rounded-xl border border-border bg-card p-4 text-sm shadow-xs">
        <p className="whitespace-pre-wrap break-words text-foreground">{c.preview}</p>
        <p className="mt-3 border-t border-border pt-3 text-muted-foreground">
          {c.replied} {c.replied === 1 ? "person" : "people"} replied within 3 days.
          {s && s.invalid + s.duplicate + s.optedOut > 0 && ` Left out: ${[s.invalid && `${s.invalid} without usable details`, s.duplicate && `${s.duplicate} repeated`, s.optedOut && `${s.optedOut} who opted out or whose address does not work`].filter(Boolean).join(", ")}.`}
          {c.counts.unconfirmed > 0 && ` ${c.counts.unconfirmed} could not be confirmed, so they were not sent again.`}
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div role="group" aria-label="Show people" className="flex overflow-x-auto border-b border-border">
          {groups.map((g) => (
            <button
              key={g.key}
              type="button"
              aria-pressed={show === g.key}
              onClick={() => { setShow(g.key); setPage(1); }}
              className={cn("min-h-11 cursor-pointer whitespace-nowrap border-b-2 px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40", show === g.key ? "border-accent text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
            >
              {g.label} <span className="tabular-nums">{g.n}</span>
            </button>
          ))}
        </div>
        <Table>
          <TableHeader><TableRow><TableHead>Person</TableHead><TableHead>{c.channel === "EMAIL" ? "Email" : "Phone"}</TableHead><TableHead>Status</TableHead><TableHead>Time</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.recipients.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{r.leadId ? <Link href={`/pipeline/${r.leadId}`} className="font-medium underline-offset-4 hover:underline">{r.name}</Link> : r.name}</TableCell>
                <TableCell className="whitespace-nowrap">{r.contact}</TableCell>
                <TableCell className="min-w-48"><StatusMark status={r.status} scheduled={r.status === "QUEUED" && state.label === "Scheduled"} />{r.reason && <p className="mt-0.5 text-muted-foreground">{r.reason}</p>}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{longTime(r.at)}</TableCell>
              </TableRow>
            ))}
            {data.recipients.length === 0 && <TableRow className="hover:bg-transparent"><TableCell colSpan={4} className="py-10 text-center text-muted-foreground">Nobody here.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
      <Pagination page={page} totalPages={Math.max(1, Math.ceil(data.total / limit))} total={data.total} pageSize={limit} onPageChange={setPage} onPageSizeChange={(n) => { setLimit(n); setPage(1); }} label="people" />
      {confirming && (
        <ConfirmDialog
          title={`Cancel ${c.name}?`}
          message={`${c.counts.waiting} people who have not got it yet will not get it. This cannot be undone. Messages already sent stay sent.`}
          confirmLabel="Cancel message"
          onClose={() => setConfirming(false)}
          onConfirm={() => { setConfirming(false); void act("cancel", "Cancelled"); }}
        />
      )}
    </div>
  );
}
