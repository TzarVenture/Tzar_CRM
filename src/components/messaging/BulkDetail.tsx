"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "@phosphor-icons/react";
import type { MessageStatus } from "@/models/Message";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { api, errorText } from "./api";
import { campaignState, type CampaignRow } from "./BulkList";
import { FilterTabs, ListEmpty, resultParts, ResultsBar, useKept, usePage } from "./lists";
import { brandLabel, channelLabel, longTime, Notice, StatusMark, useLoad } from "./shared";

interface Recipient {
  id: string;
  leadId?: string;
  name: string;
  contact: string;
  status: MessageStatus;
  reason?: string;
  at?: string;
}
interface Detail {
  campaign: CampaignRow & { replied: number };
  total: number;
  recipients: Recipient[];
}

const Back = () => <Link href="/messages/bulk" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft size={16} /> Bulk messages</Link>;

/** Often while messages are going out, and now and then once everyone has been handled. */
const pace = (d: Detail | undefined) => (d && !d.campaign.counts.waiting ? 30_000 : 5000);

export function BulkDetail({ id }: { id: string }) {
  const { notify } = useToast();
  const [show, setShow] = React.useState("");
  const [limit, setLimit] = React.useState(25);
  const [page, setPage] = usePage(`${show}|${limit}`);
  const [confirming, setConfirming] = React.useState(false);
  const url = `/campaigns/${id}?show=${show}&page=${page}&limit=${limit}`;
  const load = React.useCallback((signal: AbortSignal) => api<Detail>("GET", url, undefined, signal), [url]);
  const { data: fresh, error, reload } = useLoad(load, pace, url);
  const data = useKept(fresh);

  const act = async (action: "pause" | "resume" | "cancel", done: string) => {
    try {
      await api("PATCH", `/campaigns/${id}`, { action });
      notify("success", done);
    } catch (err) {
      notify("error", errorText(err));
    }
    void reload();
  };

  if (!data) {
    return (
      <div className="space-y-4">
        <Back />
        {error ? <Notice tone="error" action={<Button size="sm" variant="outline" onClick={() => void reload()}>Try again</Button>}>{error}</Notice> : <><Skeleton className="h-14 w-full max-w-md" /><Skeleton className="h-48 w-full" /><Skeleton className="h-72 w-full" /></>}
      </div>
    );
  }
  const c = data.campaign;
  const state = campaignState(c);
  const s = c.skipped;
  const failed = c.counts.failed + c.counts.unconfirmed;
  const groups = [
    { key: "", label: "Everyone", count: c.recipientCount },
    { key: "waiting", label: "Waiting", count: c.counts.waiting },
    { key: "sent", label: "Sent", count: c.counts.sent },
    { key: "delivered", label: "Delivered", count: c.counts.delivered },
    { key: "read", label: "Read", count: c.counts.read },
    { key: "failed", label: "Not sent", count: failed },
    ...(c.counts.cancelled ? [{ key: "cancelled", label: "Cancelled", count: c.counts.cancelled }] : []),
  ];
  const leftOut = s ? [s.invalid && `${s.invalid} without usable details`, s.duplicate && `${s.duplicate} repeated`, s.optedOut && `${s.optedOut} who opted out or whose address does not work`].filter(Boolean) : [];
  const mark = (r: Recipient) => (
    <>
      <StatusMark status={r.status} scheduled={r.status === "QUEUED" && state.key === "scheduled"} />
      {r.reason && <p className="mt-0.5 text-muted-foreground [overflow-wrap:anywhere]">{r.reason}</p>}
    </>
  );
  const nameOf = (r: Recipient) => (r.leadId ? <Link href={`/pipeline/${r.leadId}`} className="font-semibold underline-offset-4 hover:underline">{r.name}</Link> : <span className="font-semibold">{r.name}</span>);

  return (
    <div className="space-y-4">
      <div>
        <Back />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground [overflow-wrap:anywhere]">{c.name}</h1>
              <Badge variant={state.variant}>{state.label}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{brandLabel(c.business)} · {channelLabel(c.channel)} · {state.key === "scheduled" ? "goes out" : "set for"} {longTime(c.scheduledAt)} · by {c.createdByName}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.status === "ACTIVE" && c.counts.waiting > 0 && <Button variant="outline" className="h-11" onClick={() => act("pause", "Paused")}>Pause</Button>}
            {c.status === "PAUSED" && <Button className="h-11" onClick={() => act("resume", "Sending again")}>Resume</Button>}
            {c.status !== "CANCELLED" && c.counts.waiting > 0 && <Button variant="outline" className="h-11 text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={() => setConfirming(true)}>Cancel message</Button>}
          </div>
        </div>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {c.status === "PAUSED" && c.pausedReason && <Notice tone="warning">{c.pausedReason}.</Notice>}

      <div className="@container">
        <div className="grid gap-4 @3xl:grid-cols-2">
          <section aria-labelledby="bulk-results" className="space-y-4 rounded-xl border border-border bg-card p-4 text-sm shadow-xs sm:p-5">
            <div>
              <h2 id="bulk-results" className="text-base font-semibold text-foreground">Results</h2>
              <p className="mt-0.5 text-muted-foreground">{c.counts.sent} of {c.recipientCount} sent. {c.replied} {c.replied === 1 ? "person" : "people"} replied within 3 days.</p>
            </div>
            <ResultsBar counts={c.counts} className="h-3" />
            <dl className="space-y-2">
              {resultParts(c.counts).filter((p) => p.n > 0).map((p) => (
                <div key={p.key} className="flex items-center gap-2">
                  <span className={cn("size-2.5 shrink-0 rounded-full", p.color)} aria-hidden="true" />
                  <dt className="flex-1 text-foreground">{p.label}</dt>
                  <dd className="font-semibold tabular-nums text-foreground">{p.n}</dd>
                </div>
              ))}
            </dl>
            {(leftOut.length > 0 || c.counts.unconfirmed > 0) && (
              <p className="border-t border-border pt-3 text-muted-foreground">
                {leftOut.length > 0 && `Left out: ${leftOut.join(", ")}. `}
                {c.counts.unconfirmed > 0 && `${c.counts.unconfirmed} could not be confirmed, so they were not sent again.`}
              </p>
            )}
          </section>
          <section aria-labelledby="bulk-message" className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm shadow-xs sm:p-5">
            <div>
              <h2 id="bulk-message" className="text-base font-semibold text-foreground">Message, as the first person gets it</h2>
              <p className="mt-0.5 text-muted-foreground [overflow-wrap:anywhere]">{c.channel === "WHATSAPP" ? `Template: ${c.title.replace(/_/g, " ")}` : `Subject: ${c.title}`}</p>
            </div>
            <p className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-foreground [overflow-wrap:anywhere]">{c.preview}</p>
          </section>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <FilterTabs label="Show people" value={show} onChange={setShow} tabs={groups} />
        {data.recipients.length === 0 ? (
          <ListEmpty action={show && <Button variant="outline" onClick={() => setShow("")}>Show everyone</Button>}>Nobody here.</ListEmpty>
        ) : (
          <div className={cn("text-sm transition-opacity", !fresh && "opacity-60")} aria-busy={!fresh}>
            <ul className="divide-y divide-border md:hidden">
              {data.recipients.map((r) => (
                <li key={r.id} className="space-y-1 p-4">
                  <p className="text-base text-foreground [overflow-wrap:anywhere]">{nameOf(r)}</p>
                  <p className="text-muted-foreground [overflow-wrap:anywhere]">{r.contact}</p>
                  <div>{mark(r)}</div>
                  {r.at && <p className="text-muted-foreground first-letter:uppercase">{longTime(r.at)}</p>}
                </li>
              ))}
            </ul>
            <table className="hidden w-full border-collapse text-left md:table">
              <thead><tr className="border-b border-border text-muted-foreground"><th className="py-3 pl-4 pr-3 font-medium">Person</th><th className="px-3 py-3 font-medium">{c.channel === "EMAIL" ? "Email" : "Phone"}</th><th className="px-3 py-3 font-medium">Status</th><th className="py-3 pl-3 pr-4 font-medium">Time</th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.recipients.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="max-w-64 py-3.5 pl-4 pr-3 text-foreground [overflow-wrap:anywhere]">{nameOf(r)}</td>
                    <td className="px-3 py-3.5 text-foreground [overflow-wrap:anywhere]">{r.contact}</td>
                    <td className="px-3 py-3.5">{mark(r)}</td>
                    <td className="whitespace-nowrap py-3.5 pl-3 pr-4 text-muted-foreground"><p className="first-letter:uppercase">{longTime(r.at)}</p></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data.total > 0 && <Pagination page={page} totalPages={Math.max(1, Math.ceil(data.total / limit))} total={data.total} pageSize={limit} onPageChange={setPage} onPageSizeChange={setLimit} label="people" />}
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
