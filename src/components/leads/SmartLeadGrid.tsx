"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowsClockwise, CaretRight, ChatText, DotsThree, DownloadSimple, Funnel, Lightning, ListChecks, MagnifyingGlass, Phone, Plus, SpinnerGap, Trash, UploadSimple, WhatsappLogo } from "@phosphor-icons/react";
import type { KanbanStage } from "@/models/Lead";
import { can } from "@/lib/permissions";
import { STAGES } from "@/lib/lead-stages";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Select } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { useToast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { StartFollowUpDialog } from "@/components/messaging/ConversationPanel";
import { savePicked } from "@/components/messaging/picked-leads";
import { Notice, remember } from "@/components/messaging/shared";
import { cn } from "@/lib/utils";
import { CreateLeadModal } from "./CreateLeadModal";
import { exportLeads } from "./export-leads";
import { ImportLeadsDialog } from "./ImportLeadsDialog";
import { LeadDialog } from "./LeadDialog";
import { leadKey, type LeadTab } from "./LeadDetails";
import { interestOf, LEAD_BRANDS, replyOverdue, rupees, shortDate, sourceLabel, type LeadRow } from "./lead-view";

/** One page of leads as the server returns it. */
export interface LeadPageData {
  leads: LeadRow[];
  total: number;
  limit: number;
  totalPages: number;
  stageMetrics: Record<string, { count: number; value: number }>;
}

const NO_FILTERS = { brand: "", stage: "", source: "", sla: "", date: "", from: "", to: "" };
type Filters = typeof NO_FILTERS;

/** Start of a local day. Relative date filters use whole days so the request does not change every render. */
function startOfDay(daysAgo: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
}

function toParams(f: Filters, search: string): URLSearchParams {
  const p = new URLSearchParams();
  if (f.brand) p.set("business", f.brand);
  if (f.stage) p.set("stage", f.stage);
  if (f.source) p.set("source", f.source);
  if (f.sla) p.set("sla", f.sla);
  if (f.date === "custom") {
    if (f.from) p.set("from", new Date(`${f.from}T00:00:00`).toISOString());
    if (f.to) p.set("to", new Date(`${f.to}T23:59:59.999`).toISOString());
  } else if (f.date) p.set("from", startOfDay(Number(f.date)));
  if (search) p.set("search", search);
  return p;
}

const requestFor = (filters: URLSearchParams, page: number, limit: number, turn: number) => {
  const p = new URLSearchParams(filters);
  p.set("page", String(page));
  p.set("limit", String(limit));
  p.set("r", String(turn));
  return p.toString();
};

const idOf = (l: LeadRow) => String(l._id ?? "");
const box = "size-4 cursor-pointer accent-(--primary)";

export function SmartLeadGrid({ initialPage }: { initialPage: LeadPageData }) {
  const router = useRouter();
  const { notify } = useToast();
  const { data: session } = useSession();
  const person = { role: session?.user?.role, permissions: session?.user?.permissions };
  const isAdmin = person.role === "SUPER_ADMIN" || person.role === "ADMIN";
  const canMessage = can(person, "messages.inbox");
  const canSendBulk = can(person, "messages.bulk");
  const given = (session?.user as { allowedBusinesses?: string[] } | undefined)?.allowedBusinesses;
  const brands = Object.entries(LEAD_BRANDS).filter(([id]) => isAdmin || !given || given.includes(id));

  // ─── Filters, page and the leads on screen. The server filters, sorts and pages ───
  const [filters, setFilters] = React.useState<Filters>(NO_FILTERS);
  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const [typed, setTyped] = React.useState("");
  const [search, setSearch] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);

  const [pageSize, setPageSize] = React.useState(initialPage.limit);
  const [turn, setTurn] = React.useState(0);
  const reload = React.useCallback(() => setTurn((t) => t + 1), []);
  const [data, setData] = React.useState(() => ({ ...initialPage, key: requestFor(new URLSearchParams(), 1, initialPage.limit, 0) }));
  const [failedKey, setFailedKey] = React.useState<string>();
  const params = toParams(filters, search);
  const filterKey = `${params}|${pageSize}`;
  // The page is remembered with the filters it was chosen under, so changing a filter goes back to page 1
  const [pageState, setPageState] = React.useState({ key: "", page: 1 });
  const totalPages = Math.max(1, data.totalPages);
  const page = Math.min(pageState.key === filterKey ? pageState.page : 1, totalPages);
  const requestKey = requestFor(params, page, pageSize, turn);
  const loading = data.key !== requestKey && failedKey !== requestKey;

  React.useEffect(() => {
    if (data.key === requestKey) return;
    const controller = new AbortController();
    fetch(`/api/v1/leads?${requestKey}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((d) => {
        setFailedKey(undefined);
        setData({ leads: d.leads, total: d.total, limit: d.limit, totalPages: d.totalPages, stageMetrics: d.stageMetrics, key: requestKey });
      })
      .catch((err) => err?.name !== "AbortError" && setFailedKey(requestKey));
    return () => controller.abort();
  }, [requestKey, data.key]);

  const { leads, total, stageMetrics } = data;
  const everyStage = Object.values(stageMetrics).reduce((n, m) => n + m.count, 0);
  const patchRow = (id: string, patch: LeadRow) => setData((d) => ({ ...d, leads: d.leads.map((l) => (idOf(l) === id ? { ...l, ...patch } : l)) }));

  /** Takes leads off the screen before the server answers. Loading the list again brings them back if it failed. */
  const dropRows = (ids: string[]) => setData((d) => {
    const kept = d.leads.filter((l) => !ids.includes(idOf(l)));
    return { ...d, leads: kept, total: d.total - (d.leads.length - kept.length) };
  });

  // ─── Popups and selection ───
  const [opened, setOpened] = React.useState<{ lead: LeadRow; tab?: LeadTab }>();
  const [show, setShow] = React.useState<"create" | "import" | "follow-up" | "delete">();
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState<"export" | "meta" | "delete">();
  const pageIds = leads.map(idOf);
  const allPicked = pageIds.length > 0 && pageIds.every((id) => picked.includes(id));
  const pick = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const pickPage = () => setPicked((p) => (allPicked ? p.filter((id) => !pageIds.includes(id)) : [...new Set([...p, ...pageIds])]));
  const extraFilters = [filters.source, filters.sla, filters.date].filter(Boolean).length;

  const move = async (lead: LeadRow, stageId: KanbanStage) => {
    const before = lead.stageId;
    patchRow(idOf(lead), { stageId });
    try {
      const res = await fetch(`/api/v1/leads/${idOf(lead)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stageId }) });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error);
      remember(leadKey(idOf(lead)));
      reload(); // the counts, and the row if it no longer matches the stage
    } catch (err) {
      patchRow(idOf(lead), { stageId: before });
      notify("error", (err instanceof Error && err.message) || "The stage could not be changed. Try again");
    }
  };

  const download = async (what: Parameters<typeof exportLeads>[0]) => {
    setBusy("export");
    try {
      const n = await exportLeads(what);
      notify(n ? "success" : "info", n ? `Downloaded ${n.toLocaleString("en-IN")} ${n === 1 ? "lead" : "leads"}` : "No leads match, so there is nothing to download");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "The download did not work. Try again");
    }
    setBusy(undefined);
  };

  const syncMeta = async () => {
    setBusy("meta");
    try {
      const res = await fetch(`/api/v1/meta/auto-sync?force=true&includeArchived=true${filters.brand ? `&business=${filters.brand}` : ""}`);
      if (!res.ok) throw new Error();
      const n = (await res.json()).summary?.totalSynced || 0;
      notify("success", n ? `${n} new ${n === 1 ? "lead" : "leads"} from Facebook` : "No new leads on Facebook");
      reload();
    } catch {
      notify("error", "Facebook leads could not be checked. Try again");
    }
    setBusy(undefined);
  };

  const removePicked = async () => {
    setBusy("delete");
    const ids = picked;
    setPicked([]);
    dropRows(ids);
    try {
      const res = await fetch("/api/v1/leads/bulk", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leadIds: ids }) });
      const d = await res.json();
      if (d.deletedCount === undefined) throw new Error(d.error);
      notify("success", `Deleted ${d.deletedCount} ${d.deletedCount === 1 ? "lead" : "leads"}`);
    } catch (err) {
      setPicked(ids);
      notify("error", (err instanceof Error && err.message) || "The leads could not be deleted. Try again");
    }
    reload();
    setBusy(undefined);
  };

  const stageSelect = (lead: LeadRow, className?: string) => (
    <Select aria-label={`Stage of ${lead.fullName}`} value={lead.stageId || "new-lead"} onChange={(e) => void move(lead, e.target.value as KanbanStage)} className={cn("w-38", className)}>
      {STAGES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </Select>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Pipeline</h1>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="size-11 sm:size-10" aria-label="More actions">{busy ? <SpinnerGap size={18} className="animate-spin" /> : <DotsThree size={22} weight="bold" />}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={reload}><ArrowsClockwise size={18} /> Refresh the list</DropdownMenuItem>
              <DropdownMenuItem disabled={Boolean(busy)} onSelect={() => void download({ filters: params })}><DownloadSimple size={18} /> Download {total === everyStage && !params.size ? "all" : "these"} {total.toLocaleString("en-IN")} leads</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setShow("import")}><UploadSimple size={18} /> Import from a CSV file</DropdownMenuItem>
              <DropdownMenuItem disabled={Boolean(busy)} onSelect={() => void syncMeta()}><Lightning size={18} /> Check Facebook for new leads</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button className="h-11 sm:h-10" onClick={() => setShow("create")}><Plus size={18} /> Add lead</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-0 basis-full sm:flex-1 sm:basis-64">
          <MagnifyingGlass size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <label htmlFor="lead-search" className="sr-only">Search leads</label>
          <Input id="lead-search" type="search" className="h-11 pl-9 sm:h-10" placeholder="Name, phone, email, company, city or lead ID" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        {brands.length > 1 && (
          <Select aria-label="Brand" className="h-11 w-auto flex-1 sm:h-10 sm:w-44 sm:flex-none" value={filters.brand} onChange={(e) => set({ brand: e.target.value })}>
            <option value="">All brands</option>
            {brands.map(([id, b]) => <option key={id} value={id}>{b.label}</option>)}
          </Select>
        )}
        <Button variant={filtersOpen || extraFilters ? "secondary" : "outline"} className="h-11 sm:h-10" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
          <Funnel size={18} /> Filters{extraFilters > 0 && ` (${extraFilters})`}
        </Button>
      </div>

      {filtersOpen && (
        <div className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Received" htmlFor="f-date">
            <Select id="f-date" value={filters.date} onChange={(e) => set({ date: e.target.value })}>
              <option value="">Any time</option>
              <option value="0">Today</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="custom">Between two dates</option>
            </Select>
          </Field>
          {filters.date === "custom" && (
            <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
              <Field label="From" htmlFor="f-from"><Input id="f-from" type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} /></Field>
              <Field label="To" htmlFor="f-to"><Input id="f-to" type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} /></Field>
            </div>
          )}
          <Field label="Came from" htmlFor="f-source">
            <Select id="f-source" value={filters.source} onChange={(e) => set({ source: e.target.value })}>
              <option value="">Anywhere</option>
              <option value="WEBSITE">Website</option>
              <option value="META_LEAD_AD">Facebook and Instagram ads</option>
              <option value="WHATSAPP">WhatsApp</option>
              <option value="MANUAL">Added by the team</option>
            </Select>
          </Field>
          <Field label="First reply" htmlFor="f-sla">
            <Select id="f-sla" value={filters.sla} onChange={(e) => set(e.target.value === "overdue" ? { sla: "overdue", stage: "new-lead" } : { sla: e.target.value })}>
              <option value="">Any</option>
              <option value="overdue">Overdue</option>
              <option value="within_sla">Still in time</option>
            </Select>
          </Field>
          {extraFilters > 0 && <div className="flex items-end"><Button variant="ghost" onClick={() => set({ source: "", sla: "", date: "", from: "", to: "" })}>Clear filters</Button></div>}
        </div>
      )}

      <div className="rounded-xl border border-border bg-card shadow-xs">
        <nav aria-label="Stage" className="flex overflow-x-auto border-b border-border px-2 [scrollbar-width:none]">
          {[{ id: "", name: "All" }, ...STAGES].map((s) => {
            const on = filters.stage === s.id;
            const m = stageMetrics[s.id];
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                title={m?.value ? `Worth ${rupees(m.value)}` : undefined}
                onClick={() => set({ stage: s.id })}
                className={cn("flex h-12 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40", on ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
              >
                {s.name} <span className={cn("tabular-nums", on ? "text-foreground" : "font-normal")}>{(s.id ? (m?.count ?? 0) : everyStage).toLocaleString("en-IN")}</span>
              </button>
            );
          })}
        </nav>

        {picked.length > 0 && (
          <div role="region" aria-label="Selected leads" className="flex flex-wrap items-center gap-2 border-b border-border bg-muted px-4 py-2.5">
            <p className="mr-2 text-sm font-medium text-foreground">{picked.length} selected</p>
            {canSendBulk && <Button size="sm" onClick={() => { savePicked(picked); router.push("/messages/bulk/new?picked=1"); }}><ChatText size={16} /> Message</Button>}
            {canMessage && <Button size="sm" variant="outline" onClick={() => (picked.length > 200 ? notify("error", "Pick up to 200 leads at a time for a follow-up plan.") : setShow("follow-up"))}><ListChecks size={16} /> Follow up</Button>}
            <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void download({ ids: picked })}><DownloadSimple size={16} /> Download</Button>
            {isAdmin && <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive-soft hover:text-destructive" disabled={Boolean(busy)} onClick={() => setShow("delete")}><Trash size={16} /> Delete</Button>}
            <Button size="sm" variant="ghost" onClick={() => setPicked([])}>Clear</Button>
          </div>
        )}

        {failedKey === requestKey && <div className="p-4"><Notice tone="error" action={<Button size="sm" variant="outline" onClick={reload}>Try again</Button>}>The leads could not be loaded.</Notice></div>}

        {leads.length === 0 && !loading ? (
          <div className="space-y-3 px-4 py-14 text-center text-sm text-muted-foreground">
            <p>{params.size ? "No leads match." : "No leads yet."}</p>
            {params.size > 0 && <Button variant="outline" onClick={() => { setFilters(NO_FILTERS); setTyped(""); }}>Show all leads</Button>}
          </div>
        ) : (
          <div className={cn("transition-opacity", loading && "opacity-60")} aria-busy={loading}>
            <ul className="divide-y divide-border xl:hidden">
              {leads.map((lead) => (
                <li key={idOf(lead)} className="space-y-3 p-4">
                  <div className="flex items-start gap-3">
                    <label className="-m-3 grid size-11 shrink-0 cursor-pointer place-items-center"><input type="checkbox" className={box} checked={picked.includes(idOf(lead))} onChange={() => pick(idOf(lead))} aria-label={`Select ${lead.fullName}`} /></label>
                    <button type="button" onClick={() => setOpened({ lead })} className="min-w-0 flex-1 cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
                      <span className="block break-words text-base font-semibold text-foreground">{lead.fullName}</span>
                      <span className="mt-0.5 block text-sm text-muted-foreground [overflow-wrap:anywhere]">{[LEAD_BRANDS[lead.business ?? ""]?.label, interestOf(lead)].filter(Boolean).join(" · ")}</span>
                      <span className="mt-0.5 block text-sm text-muted-foreground">{shortDate(lead.createdAt)}{replyOverdue(lead) && <span className="font-medium text-destructive"> · Reply overdue</span>}</span>
                    </button>
                    <CaretRight size={18} className="mt-1 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <div className="flex items-center gap-2">
                    {stageSelect(lead, "h-11 min-w-0 flex-1")}
                    {canMessage && <Button variant="outline" size="icon" className="size-11" onClick={() => setOpened({ lead, tab: "whatsapp" })} aria-label={`WhatsApp ${lead.fullName}`}><WhatsappLogo size={20} /></Button>}
                    <Button asChild variant="outline" size="icon" className="size-11"><a href={`tel:${lead.phone}`} aria-label={`Call ${lead.fullName}`}><Phone size={20} /></a></Button>
                  </div>
                </li>
              ))}
            </ul>

            <table className="hidden w-full border-collapse text-left text-sm xl:table">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="w-12 py-3 pl-4"><input type="checkbox" className={box} checked={allPicked} onChange={pickPage} aria-label="Select every lead on this page" /></th>
                  <th className="px-3 py-3 font-medium">Lead</th>
                  <th className="px-3 py-3 font-medium">Contact</th>
                  <th className="px-3 py-3 font-medium">Interested in</th>
                  <th className="px-3 py-3 font-medium">Received</th>
                  <th className="px-3 py-3 font-medium">Stage</th>
                  <th className="py-3 pl-3 pr-4"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {leads.map((lead) => (
                  <tr key={idOf(lead)} onClick={() => setOpened({ lead })} className={cn("cursor-pointer align-top hover:bg-muted", picked.includes(idOf(lead)) && "bg-muted")}>
                    <td className="py-3.5 pl-4" onClick={(e) => e.stopPropagation()}><input type="checkbox" className={cn(box, "mt-0.5")} checked={picked.includes(idOf(lead))} onChange={() => pick(idOf(lead))} aria-label={`Select ${lead.fullName}`} /></td>
                    <td className="max-w-56 px-3 py-3.5">
                      <button type="button" className="cursor-pointer break-words text-left font-semibold text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40">{lead.fullName}</button>
                      <p className="mt-0.5 text-muted-foreground">{LEAD_BRANDS[lead.business ?? ""]?.label} <span className="whitespace-nowrap">{lead.leadCustomId}</span></p>
                    </td>
                    <td className="max-w-64 px-3 py-3.5">
                      <p className="min-w-46 whitespace-nowrap text-foreground">{lead.phone}</p>
                      <p className="mt-0.5 text-muted-foreground [overflow-wrap:anywhere]">{lead.email}</p>
                    </td>
                    <td className="max-w-64 px-3 py-3.5">
                      <p className="break-words text-foreground">{interestOf(lead) || "Not given"}</p>
                      <p className="mt-0.5 text-muted-foreground">{[sourceLabel(lead.source), lead.estimatedBudget ? rupees(lead.estimatedBudget) : ""].filter(Boolean).join(" · ")}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5">
                      <p className="text-foreground">{shortDate(lead.createdAt)}</p>
                      {replyOverdue(lead) && <p className="mt-0.5 font-medium text-destructive">Reply overdue</p>}
                    </td>
                    <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>{stageSelect(lead)}</td>
                    <td className="py-2.5 pl-3 pr-4" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1">
                        {canMessage && <Button variant="ghost" size="icon" onClick={() => setOpened({ lead, tab: "whatsapp" })} aria-label={`WhatsApp ${lead.fullName}`} title="WhatsApp"><WhatsappLogo size={20} /></Button>}
                        <Button variant="ghost" size="icon" onClick={() => setOpened({ lead })} aria-label={`Open ${lead.fullName}`} title="Open lead"><CaretRight size={18} /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {total > 0 && <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={(p) => setPageState({ key: filterKey, page: Math.min(Math.max(1, p), totalPages) })} onPageSizeChange={setPageSize} label="leads" />}

      {opened && (
        <LeadDialog
          key={idOf(opened.lead)}
          lead={opened.lead}
          startOn={opened.tab}
          onClose={() => setOpened(undefined)}
          onChanged={(lead) => { patchRow(idOf(opened.lead), lead); reload(); }}
          onDeleted={(work) => {
            const id = idOf(opened.lead);
            setOpened(undefined);
            setPicked((p) => p.filter((x) => x !== id));
            dropRows([id]);
            void work.then(reload);
          }}
        />
      )}
      {show === "create" && <CreateLeadModal isOpen onClose={() => setShow(undefined)} onLeadCreated={reload} />}
      {show === "import" && <ImportLeadsDialog onClose={() => setShow(undefined)} onImported={reload} />}
      {show === "follow-up" && <StartFollowUpDialog leadIds={picked} title={`Start a follow-up for ${picked.length} ${picked.length === 1 ? "lead" : "leads"}`} onClose={() => setShow(undefined)} onStarted={() => setPicked([])} />}
      {show === "delete" && (
        <ConfirmDialog title={`Delete ${picked.length} ${picked.length === 1 ? "lead" : "leads"}?`} message="The leads and their notes are removed for good. This cannot be undone." confirmLabel="Delete leads" cancelLabel="Keep leads" onClose={() => setShow(undefined)} onConfirm={() => { setShow(undefined); void removePicked(); }} />
      )}
    </div>
  );
}
