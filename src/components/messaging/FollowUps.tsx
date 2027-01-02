"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { DotsThree, PencilSimple, Plus, Trash } from "@phosphor-icons/react";
import type { FollowUpStep } from "@/models/FollowUpPlan";
import { can } from "@/lib/permissions";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select } from "@/components/ui/form-field";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { api, errorText } from "./api";
import { FilterTabs, ListEmpty, ListSkeleton, SearchBox, usePage } from "./lists";
import { brandLabel, ChannelIcon, channelLabel, longTime, Notice, useLoad } from "./shared";
import { useBrands } from "./Templates";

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
type View = "plans" | "upcoming";

export function stepWhen(hours: number): string {
  if (hours === 0) return "Straight away";
  if (hours % 24 === 0) return `After ${hours / 24} ${hours === 24 ? "day" : "days"}`;
  return `After ${hours} ${hours === 1 ? "hour" : "hours"}`;
}

const loadPlans = (signal: AbortSignal) => api<{ plans: PlanView[] }>("GET", "/plans", undefined, signal);
const loadUpcoming = (signal: AbortSignal) => api<{ total: number; upcoming: Upcoming[] }>("GET", "/follow-ups", undefined, signal);

const messageCount = (p: PlanView) => `${p.steps.length} ${p.steps.length === 1 ? "message" : "messages"}`;
const stepTimes = (p: PlanView) => p.steps.map((s, i) => (i ? stepWhen(s.afterHours).toLowerCase() : stepWhen(s.afterHours))).join(", ");
const startsHow = (p: PlanView) => (p.autoStart ? "By itself, for new website leads" : "When you start it for a lead");
const PlanStatus = ({ plan }: { plan: PlanView }) => <Badge variant={plan.isActive ? "success" : "secondary"}>{plan.isActive ? "On" : "Off"}</Badge>;

export function FollowUps() {
  const router = useRouter();
  const { data: session } = useSession();
  const mayEdit = can({ role: session?.user?.role, permissions: session?.user?.permissions }, "messages.bulk");
  const brands = useBrands();
  const { notify } = useToast();
  const [view, setView] = React.useState<View>("plans");
  const [search, setSearch] = React.useState("");
  const [brand, setBrand] = React.useState("");
  const [limit, setLimit] = React.useState(25);
  const [wantedPage, setPage] = usePage(`${view}|${search}|${brand}|${limit}`);
  const [removing, setRemoving] = React.useState<PlanView>();
  const [stopping, setStopping] = React.useState<Upcoming>();

  const plans = useLoad(loadPlans, 0, "follow-up-plans");
  const upcoming = useLoad(loadUpcoming, 30_000, "follow-ups-waiting");

  const q = search.trim().toLowerCase();
  const inBrand = (x: { business: string }) => !brand || x.business === brand;
  const planRows = (plans.data?.plans ?? []).filter((p) => inBrand(p) && p.name.toLowerCase().includes(q));
  const upcomingRows = (upcoming.data?.upcoming ?? []).filter((u) => inBrand(u) && `${u.name} ${u.plan ?? ""}`.toLowerCase().includes(q));
  const list = view === "plans" ? plans : upcoming;
  const total = view === "plans" ? planRows.length : upcomingRows.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(wantedPage, totalPages);
  const slice = <T,>(rows: T[]) => rows.slice((page - 1) * limit, page * limit);
  const allWaiting = upcoming.data?.total;
  const loaded = upcoming.data?.upcoming.length ?? 0;
  const filtered = Boolean(q || brand);
  const clear = <Button variant="outline" onClick={() => { setSearch(""); setBrand(""); }}>{view === "plans" ? "Show all plans" : "Show everyone"}</Button>;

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

  /** A choice in the menu must not also open the row behind it. */
  const planMenu = (p: PlanView) => (
    <div onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-11" aria-label={`Actions for ${p.name}`}><DotsThree size={22} weight="bold" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => router.push(`/messages/follow-ups/${p._id}`)}><PencilSimple size={18} /> Edit plan</DropdownMenuItem>
          <DropdownMenuItem className="text-destructive" onSelect={() => setRemoving(p)}><Trash size={18} /> Delete plan</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
  const planName = (p: PlanView) =>
    mayEdit ? <Link href={`/messages/follow-ups/${p._id}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-foreground outline-none [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:ring-ring/40">{p.name}</Link> : <span className="font-semibold text-foreground [overflow-wrap:anywhere]">{p.name}</span>;
  const personName = (u: Upcoming) => (u.leadId ? <Link href={`/pipeline/${u.leadId}`} className="font-semibold text-foreground underline-offset-4 [overflow-wrap:anywhere] hover:underline">{u.name}</Link> : <span className="font-semibold text-foreground [overflow-wrap:anywhere]">{u.name}</span>);
  const stopButton = (u: Upcoming) => <Button variant="outline" className="h-11" onClick={() => setStopping(u)} aria-label={`${u.followUpId ? "Stop plan" : "Cancel message"} for ${u.name}`}>{u.followUpId ? "Stop plan" : "Cancel message"}</Button>;
  const head = "px-3 py-3 font-medium first:pl-4 last:pr-4";
  const cell = "px-3 py-3.5 first:pl-4 last:pr-4";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Follow-ups"
        description="A plan stops when the person replies on WhatsApp, but not by email."
        actions={mayEdit && <Button asChild className="h-11"><Link href="/messages/follow-ups/new"><Plus size={18} /> New plan</Link></Button>}
      />
      <div className="flex flex-wrap gap-2">
        <SearchBox id="fu-search" label="Search follow-ups" placeholder={view === "plans" ? "Search plans" : "Search people or plans"} value={search} onChange={setSearch} />
        {brands.length > 1 && (
          <Select aria-label="Brand" className="h-11 sm:w-44" value={brand} onChange={(e) => setBrand(e.target.value)}>
            <option value="">All brands</option>
            {brands.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </Select>
        )}
      </div>
      {list.error && <Notice tone="error" action={<Button size="sm" variant="outline" onClick={() => void list.reload()}>Try again</Button>}>{list.error}</Notice>}

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <FilterTabs label="Show" value={view} onChange={setView} tabs={[{ key: "plans", label: "Plans", count: plans.data?.plans.length }, { key: "upcoming", label: "Waiting to go out", count: allWaiting }]} />
        {view === "upcoming" && allWaiting !== undefined && allWaiting > loaded && <p className="border-b border-border bg-muted px-4 py-2.5 text-sm text-foreground">These are the next {loaded} of {allWaiting.toLocaleString("en-IN")} messages. Search looks through these only.</p>}
        {!list.data ? (
          !list.error && <ListSkeleton />
        ) : total === 0 ? (
          filtered ? (
            <ListEmpty action={clear}>{view === "plans" ? "No plans match." : "Nobody matches."}</ListEmpty>
          ) : view === "plans" ? (
            <ListEmpty action={mayEdit && <Button asChild variant="outline"><Link href="/messages/follow-ups/new">Write the first plan</Link></Button>}>No plans yet. A plan sends a few messages to a lead over days or weeks.</ListEmpty>
          ) : (
            <ListEmpty>Nothing is waiting to go out.</ListEmpty>
          )
        ) : view === "plans" ? (
          <div className="text-sm">
            <ul className="divide-y divide-border xl:hidden">
              {slice(planRows).map((p) => (
                <li key={p._id} className={cn("flex items-start gap-2 p-4", mayEdit && "cursor-pointer hover:bg-muted")} onClick={mayEdit ? () => router.push(`/messages/follow-ups/${p._id}`) : undefined}>
                  <div className="min-w-0 flex-1 space-y-1 text-muted-foreground">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base">{planName(p)} <PlanStatus plan={p} /></p>
                    <p>{brandLabel(p.business)} · {channelLabel(p.channel)} · {p.people} {p.people === 1 ? "person" : "people"} in it</p>
                    <p className="text-foreground">{messageCount(p)}: {stepTimes(p).toLowerCase()}</p>
                    <p>Starts {startsHow(p).toLowerCase()}</p>
                  </div>
                  {mayEdit && <div className="-mr-2 -mt-2 shrink-0">{planMenu(p)}</div>}
                </li>
              ))}
            </ul>
            <table className="hidden w-full border-collapse text-left xl:table">
              <thead><tr className="border-b border-border text-muted-foreground"><th className={head}>Plan</th><th className={head}>Messages</th><th className={head}>Starts</th><th className={head}>People in it</th><th className={head}>Status</th>{mayEdit && <th className={head}><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody className="divide-y divide-border">
                {slice(planRows).map((p) => (
                  <tr key={p._id} className={cn("align-top", mayEdit && "cursor-pointer hover:bg-muted")} onClick={mayEdit ? () => router.push(`/messages/follow-ups/${p._id}`) : undefined}>
                    <td className={cn(cell, "max-w-80")}>{planName(p)}<p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground"><ChannelIcon channel={p.channel} size={14} /> {brandLabel(p.business)}</p></td>
                    <td className={cn(cell, "max-w-80")}><p className="text-foreground">{messageCount(p)}</p><p className="mt-0.5 text-muted-foreground">{stepTimes(p)}</p></td>
                    <td className={cn(cell, "text-foreground")}>{startsHow(p)}</td>
                    <td className={cn(cell, "tabular-nums text-foreground")}>{p.people}</td>
                    <td className={cell}><PlanStatus plan={p} /></td>
                    {mayEdit && <td className="w-16 py-1.5 pr-2">{planMenu(p)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-sm">
            <ul className="divide-y divide-border xl:hidden">
              {slice(upcomingRows).map((u) => (
                <li key={u.id} className="space-y-3 p-4">
                  <div className="space-y-1 text-muted-foreground">
                    <p className="text-base">{personName(u)}</p>
                    <p className="font-medium text-foreground">Goes out {longTime(u.dueAt)}</p>
                    <p>{brandLabel(u.business)} · {channelLabel(u.channel)} · {u.plan ?? "Single message"}</p>
                    <p className="line-clamp-3 text-foreground [overflow-wrap:anywhere]">{u.text}</p>
                  </div>
                  {stopButton(u)}
                </li>
              ))}
            </ul>
            <table className="hidden w-full border-collapse text-left xl:table">
              <thead><tr className="border-b border-border text-muted-foreground"><th className={head}>Person</th><th className={head}>Message</th><th className={head}>Goes out</th><th className={head}><span className="sr-only">Actions</span></th></tr></thead>
              <tbody className="divide-y divide-border">
                {slice(upcomingRows).map((u) => (
                  <tr key={u.id} className="align-top">
                    <td className={cn(cell, "max-w-64")}>{personName(u)}<p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground"><ChannelIcon channel={u.channel} size={14} /> {brandLabel(u.business)}</p></td>
                    <td className={cn(cell, "max-w-md")}><p className="line-clamp-2 text-foreground [overflow-wrap:anywhere]" title={u.text}>{u.text}</p><p className="mt-0.5 text-muted-foreground">{u.plan ?? "Single message"}</p></td>
                    <td className={cn(cell, "whitespace-nowrap text-foreground")}><p className="first-letter:uppercase">{longTime(u.dueAt)}</p></td>
                    <td className="py-2.5 pl-3 pr-4 text-right">{stopButton(u)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {total > 0 && <Pagination page={page} totalPages={totalPages} total={total} pageSize={limit} onPageChange={setPage} onPageSizeChange={setLimit} label={view === "plans" ? "plans" : "messages"} />}
      {removing && (
        <ConfirmDialog
          title={`Delete ${removing.name}?`}
          message={removing.people ? `${removing.people} ${removing.people === 1 ? "person is" : "people are"} in this plan. They will not get the messages still waiting. This cannot be undone.` : "This cannot be undone."}
          confirmLabel="Delete plan"
          onClose={() => setRemoving(undefined)}
          onConfirm={() => { const p = removing; setRemoving(undefined); void act(() => api("DELETE", `/plans/${p._id}`), "Plan deleted"); }}
        />
      )}
      {stopping && (
        <ConfirmDialog
          title={stopping.followUpId ? `Stop the plan for ${stopping.name}?` : `Cancel the message to ${stopping.name}?`}
          message={stopping.followUpId ? `${stopping.name} will not get the messages still waiting in ${stopping.plan ?? "this plan"}. Other people stay in it.` : `It was going out ${longTime(stopping.dueAt)}.`}
          confirmLabel={stopping.followUpId ? "Stop plan" : "Cancel message"}
          onClose={() => setStopping(undefined)}
          onConfirm={() => {
            const u = stopping;
            setStopping(undefined);
            void act(() => (u.followUpId ? api("DELETE", `/follow-ups/${u.followUpId}`) : api("PATCH", `/messages/${u.id}`, { action: "cancel" })), u.followUpId ? `Plan stopped for ${u.name}` : "Message cancelled");
          }}
        />
      )}
    </div>
  );
}
