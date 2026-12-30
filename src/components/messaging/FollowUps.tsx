"use client";

import * as React from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { MagnifyingGlass, Plus, X } from "@phosphor-icons/react";
import type { FollowUpStep } from "@/models/FollowUpPlan";
import { can } from "@/lib/permissions";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { api, errorText } from "./api";
import { brandLabel, ChannelIcon, longTime, Notice, useLoad } from "./shared";

export interface PlanView {
  _id: string;
  name: string;
  business: string;
  channel: "WHATSAPP" | "EMAIL";
  steps: FollowUpStep[];
  autoStart: boolean;
  isActive: boolean;
  people: number;
}
interface Upcoming {
  id: string;
  leadId?: string;
  name: string;
  business: string;
  channel: string;
  text: string;
  plan?: string;
  followUpId?: string;
  dueAt: string;
}

export function stepWhen(hours: number): string {
  if (hours === 0) return "Straight away";
  if (hours % 24 === 0) return `After ${hours / 24} ${hours === 24 ? "day" : "days"}`;
  return `After ${hours} ${hours === 1 ? "hour" : "hours"}`;
}

export function FollowUps() {
  const { data: session } = useSession();
  const mayEdit = can({ role: session?.user?.role, permissions: session?.user?.permissions }, "messages.bulk");
  const { notify } = useToast();
  const [view, setView] = React.useState<"plans" | "upcoming">("plans");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(25);
  const [removing, setRemoving] = React.useState<PlanView>();

  const loadPlans = React.useCallback((signal: AbortSignal) => api<{ plans: PlanView[] }>("GET", "/plans", undefined, signal), []);
  const loadUpcoming = React.useCallback((signal: AbortSignal) => api<{ upcoming: Upcoming[] }>("GET", "/follow-ups", undefined, signal), []);
  const plans = useLoad(loadPlans);
  const upcoming = useLoad(loadUpcoming, 30_000);

  const q = search.trim().toLowerCase();
  const planRows = (plans.data?.plans ?? []).filter((p) => p.name.toLowerCase().includes(q));
  const upcomingRows = (upcoming.data?.upcoming ?? []).filter((u) => `${u.name} ${u.plan ?? ""}`.toLowerCase().includes(q));
  const list = view === "plans" ? plans : upcoming;
  const total = view === "plans" ? planRows.length : upcomingRows.length;
  const slice = <T,>(rows: T[]) => rows.slice((page - 1) * limit, page * limit);
  const show = (v: "plans" | "upcoming") => { setView(v); setPage(1); };

  const act = async (run: () => Promise<unknown>, done: string) => {
    try {
      await run();
      notify("success", done);
    } catch (err) {
      notify("error", errorText(err));
    }
    void plans.reload();
    void upcoming.reload();
  };

  const empty = (columns: number, text: string) => (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={columns} className="py-12 text-center text-muted-foreground">
        {q ? <Button variant="outline" onClick={() => setSearch("")}>Nothing matches. Clear search</Button> : text}
      </TableCell>
    </TableRow>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Follow-ups"
        description="A plan sends a few messages over days or weeks, and stops for a person when they reply on WhatsApp. Stop it yourself if they answer by email."
        actions={mayEdit && <Button asChild className="h-11"><Link href="/messages/follow-ups/new"><Plus size={18} /> New plan</Link></Button>}
      />
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Show" className="inline-flex rounded-lg bg-muted p-1">
          {([["plans", "Plans"], ["upcoming", "Waiting to go out"]] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => show(v)} className={cn("h-9 cursor-pointer whitespace-nowrap rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40", view === v ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground")}>
              {label}
            </button>
          ))}
        </div>
        <div className="relative w-full max-w-xs">
          <MagnifyingGlass size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <label htmlFor="fu-search" className="sr-only">Search follow-ups</label>
          <Input id="fu-search" type="search" className="h-11 pl-9" placeholder={view === "plans" ? "Search plans" : "Search people or plans"} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
      </div>
      {list.error && <Notice tone="error">{list.error}</Notice>}

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        {list.loading && !list.data ? (
          <div className="space-y-3 p-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
        ) : view === "plans" ? (
          <Table>
            <TableHeader><TableRow><TableHead>Plan</TableHead><TableHead>Messages</TableHead><TableHead>Starts</TableHead><TableHead className="text-right">People in it</TableHead><TableHead>Status</TableHead>{mayEdit && <TableHead><span className="sr-only">Actions</span></TableHead>}</TableRow></TableHeader>
            <TableBody>
              {slice(planRows).map((p) => (
                <TableRow key={p._id}>
                  <TableCell className="min-w-48">
                    {mayEdit ? <Link href={`/messages/follow-ups/${p._id}`} className="font-medium underline-offset-4 hover:underline">{p.name}</Link> : <span className="font-medium">{p.name}</span>}
                    <span className="mt-0.5 flex items-center gap-1.5 text-muted-foreground"><ChannelIcon channel={p.channel} size={14} /> {brandLabel(p.business)}</span>
                  </TableCell>
                  <TableCell className="min-w-48 text-muted-foreground">{p.steps.map((s) => stepWhen(s.afterHours)).join(", ")}</TableCell>
                  <TableCell className="min-w-40">{p.autoStart ? "By itself, for new website leads" : "When you start it"}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.people}</TableCell>
                  <TableCell><Badge variant={p.isActive ? "success" : "secondary"}>{p.isActive ? "On" : "Off"}</Badge></TableCell>
                  {mayEdit && (
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button asChild variant="ghost" className="h-11"><Link href={`/messages/follow-ups/${p._id}`}>Edit</Link></Button>
                        <Button variant="ghost" className="h-11 text-destructive" onClick={() => setRemoving(p)}>Delete</Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
              {planRows.length === 0 && empty(6, "No plans yet. A plan needs a connected sender and, for WhatsApp, an approved template.")}
            </TableBody>
          </Table>
        ) : (
          <Table>
            <TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Message</TableHead><TableHead>Plan</TableHead><TableHead>Goes out</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {slice(upcomingRows).map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="min-w-40">
                    {u.leadId ? <Link href={`/pipeline/${u.leadId}`} className="font-medium underline-offset-4 hover:underline">{u.name}</Link> : u.name}
                    <span className="mt-0.5 flex items-center gap-1.5 text-muted-foreground"><ChannelIcon channel={u.channel} size={14} /> {brandLabel(u.business)}</span>
                  </TableCell>
                  <TableCell className="min-w-56 max-w-sm"><span className="line-clamp-2">{u.text}</span></TableCell>
                  <TableCell className="whitespace-nowrap">{u.plan ?? "Single message"}</TableCell>
                  <TableCell className="whitespace-nowrap">{longTime(u.dueAt)}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      className="h-11"
                      onClick={() => act(() => (u.followUpId ? api("DELETE", `/follow-ups/${u.followUpId}`) : api("PATCH", `/messages/${u.id}`, { action: "cancel" })), u.followUpId ? "Plan stopped for this person" : "Message cancelled")}
                    >
                      <X size={16} /> {u.followUpId ? "Stop plan" : "Cancel message"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {upcomingRows.length === 0 && empty(5, "Nothing is waiting to go out.")}
            </TableBody>
          </Table>
        )}
      </div>
      <Pagination page={page} totalPages={Math.max(1, Math.ceil(total / limit))} total={total} pageSize={limit} onPageChange={setPage} onPageSizeChange={(n) => { setLimit(n); setPage(1); }} label={view === "plans" ? "plans" : "messages"} />
      {removing && (
        <ConfirmDialog
          title={`Delete ${removing.name}?`}
          message={removing.people ? `${removing.people} ${removing.people === 1 ? "person is" : "people are"} in this plan. They will not get the messages still waiting. This cannot be undone.` : "This cannot be undone."}
          confirmLabel="Delete plan"
          onClose={() => setRemoving(undefined)}
          onConfirm={() => { const p = removing; setRemoving(undefined); void act(() => api("DELETE", `/plans/${p._id}`), "Plan deleted"); }}
        />
      )}
    </div>
  );
}
