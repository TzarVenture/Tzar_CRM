"use client";

import * as React from "react";
import { ArrowLeft, ArrowSquareOut, Copy, DotsThree, EnvelopeSimple, FileText, PencilSimple, Phone, SpinnerGap, Trash, UserCheck, WarningCircle, WhatsappLogo } from "@phosphor-icons/react";
import { useSession } from "next-auth/react";
import type { KanbanStage } from "@/models/Lead";
import { STAGES } from "@/lib/lead-stages";
import { can } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Select, Textarea } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { ConversationPanel } from "@/components/messaging/ConversationPanel";
import { Notice, remember, useLoad } from "@/components/messaging/shared";
import { cn } from "@/lib/utils";
import { answersOf, dateTime, LEAD_BRANDS, replyOverdue, rupees, sourceLabel, type LeadRow } from "./lead-view";

export interface LeadDetailData {
  lead: LeadRow;
  notes: { id: string; text: string; by: string; at: string }[];
  team: { id: string; name: string }[];
}
export const leadKey = (id: string) => `lead?${id}`;
export type LeadTab = "details" | "notes" | "whatsapp" | "email";

async function call<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api/v1${path}`, { method, signal, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }).catch((err) => {
    if (signal?.aborted) throw err;
    throw new Error("Could not reach the CRM. Check your internet connection and try again");
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || "Something went wrong. Try again");
  return data as T;
}
const say = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Try again");

/** One lead: details on the left, notes and chats on the right. The popup and the lead's own page both draw this. */
export function LeadDetails({
  leadId,
  preview,
  startOn = "notes",
  titleAs: Title = "h1",
  onBack,
  inDialog,
  onChanged,
  onDeleted,
  onEditing,
}: {
  leadId: string;
  /** What the list already knows, shown while the rest loads */
  preview?: LeadRow;
  startOn?: LeadTab;
  titleAs?: React.ElementType;
  onBack?: () => void;
  /** Leaves room for the close button */
  inDialog?: boolean;
  onChanged?: (lead: LeadRow) => void;
  /** In the popup this is called at once, and the promise says whether the server agreed */
  onDeleted?: (work: Promise<boolean>) => void;
  onEditing?: (on: boolean) => void;
}) {
  const { notify } = useToast();
  const { data: session } = useSession();
  const person = { role: session?.user?.role, permissions: session?.user?.permissions };
  const canMessage = can(person, "messages.inbox");
  const isAdmin = person.role === "SUPER_ADMIN" || person.role === "ADMIN";

  const load = React.useCallback((signal: AbortSignal) => call<LeadDetailData>(`/leads/${leadId}`, "GET", undefined, signal), [leadId]);
  const { data: loaded, error, reload } = useLoad(load, 0, leadKey(leadId));
  /** Newer than what was loaded, after a change made here */
  const [saved, setSaved] = React.useState<{ over: unknown; data: LeadDetailData }>();
  const data = saved && saved.over === loaded ? saved.data : loaded;
  const [movingTo, setMovingTo] = React.useState<KanbanStage>();
  const lead: LeadRow | undefined = data?.lead ?? preview;

  const [tab, setTab] = React.useState<LeadTab>(startOn);
  const [editing, setEditingState] = React.useState(false);
  const setEditing = (on: boolean) => {
    setEditingState(on);
    onEditing?.(on);
  };
  const [asking, setAsking] = React.useState<"delete" | "convert">();
  const [converting, setConverting] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [portal, setPortal] = React.useState<{ url: string; passcode?: string }>();

  const take = (next: LeadDetailData) => {
    setSaved({ over: loaded, data: next });
    remember(leadKey(leadId), next); // so opening it again does not flash the old values
    onChanged?.(next.lead);
  };

  const move = async (stageId: KanbanStage) => {
    if (!lead || movingTo || stageId === lead.stageId) return;
    setMovingTo(stageId);
    try {
      take(await call<LeadDetailData>(`/leads/${leadId}`, "PATCH", { stageId }));
    } catch (err) {
      notify("error", say(err));
    }
    setMovingTo(undefined);
  };

  const remove = async () => {
    const work = call(`/leads/${leadId}`, "DELETE").then(
      () => {
        remember(leadKey(leadId));
        notify("success", "Lead deleted");
        return true;
      },
      (err) => {
        notify("error", say(err));
        return false;
      }
    );
    // On top of the pipeline it closes at once. On its own page the list must wait for the server
    if (inDialog) return onDeleted?.(work);
    setDeleting(true);
    if (await work) onDeleted?.(work);
    else setDeleting(false);
  };

  const convert = async () => {
    if (!lead) return;
    setConverting(true);
    try {
      const r = await call<{ portalUrl: string; portalPasscode?: string; client?: { portalPasscode?: string } }>("/clients/convert", "POST", {
        leadId,
        companyName: lead.companyName || lead.fullName || "Client",
        monthlyRetainerBudget: lead.estimatedBudget || 0,
      });
      setPortal({ url: r.portalUrl, passcode: r.portalPasscode ?? r.client?.portalPasscode });
      const next = await call<LeadDetailData>(`/leads/${leadId}`);
      take(next);
    } catch (err) {
      notify("error", say(err));
    }
    setConverting(false);
  };

  if (!lead) {
    return (
      <div className="p-6">
        {error ? (
          <Notice tone="error" action={<Button variant="outline" size="sm" onClick={() => void reload()}>Try again</Button>}>{error}</Notice>
        ) : (
          <div className="space-y-4" aria-label="Loading lead"><Skeleton className="h-8 w-64" /><Skeleton className="h-11 w-full" /><Skeleton className="h-48 w-full" /></div>
        )}
      </div>
    );
  }

  const stage = movingTo ?? lead.stageId ?? "new-lead";
  const at = STAGES.findIndex((s) => s.id === stage);
  const brand = LEAD_BRANDS[lead.business ?? "tzar"];
  const converted = lead.status === "CONVERTED";
  const tabs: { id: LeadTab; label: string; onlyNarrow?: boolean }[] = [
    { id: "details", label: "Details", onlyNarrow: true },
    { id: "notes", label: "Notes" },
    ...(canMessage ? ([{ id: "whatsapp", label: "WhatsApp" }, { id: "email", label: "Email" }] as const) : []),
  ];
  // Wide screens always show the details beside the tabs
  const beside: LeadTab = tab === "details" ? "notes" : tab;

  return (
    <div className="@container flex h-full min-h-0 flex-col bg-card">
      <header className="flex flex-col gap-4 border-b border-border p-4 sm:px-6">
        <div className={cn("flex items-start gap-3", inDialog && "pr-10")}>
          {onBack && (
            <Button variant="ghost" size="icon" className="-ml-2 size-11" onClick={onBack} aria-label="Back to pipeline"><ArrowLeft size={20} /></Button>
          )}
          <div className="min-w-0 flex-1">
            <Title className="break-words text-xl font-semibold leading-7 text-foreground">{lead.fullName || "Unnamed lead"}</Title>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span>{lead.leadCustomId}</span>
              <span>{brand?.label ?? lead.business}</span>
              {replyOverdue(lead) && <span className="inline-flex items-center gap-1 font-medium text-destructive"><WarningCircle size={16} /> First reply overdue</span>}
              {converted && <span className="inline-flex items-center gap-1 font-medium text-success"><UserCheck size={16} /> Client</span>}
            </p>
          </div>
          {lead.phone && (
            <Button asChild variant="outline" className="h-11 sm:h-10"><a href={`tel:${lead.phone}`} aria-label={`Call ${lead.phone}`}><Phone size={18} /> <span className="hidden sm:inline">Call</span></a></Button>
          )}
          {(isAdmin || !converted) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon" className="size-11 sm:size-10" aria-label="Lead options">{converting || deleting ? <SpinnerGap size={18} className="animate-spin" /> : <DotsThree size={22} weight="bold" />}</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {!converted && <DropdownMenuItem onSelect={() => setAsking("convert")}><UserCheck size={18} /> Convert to client</DropdownMenuItem>}
                {inDialog && <DropdownMenuItem asChild><a href={`/pipeline/${leadId}`} target="_blank" rel="noreferrer"><ArrowSquareOut size={18} /> Open in a new tab</a></DropdownMenuItem>}
                {isAdmin && <><DropdownMenuSeparator /><DropdownMenuItem destructive onSelect={() => setAsking("delete")}><Trash size={18} /> Delete lead</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <div className="@4xl:hidden">
          <label htmlFor="lead-stage" className="sr-only">Stage</label>
          <Select id="lead-stage" className="h-11 font-medium" value={stage} onChange={(e) => void move(e.target.value as KanbanStage)}>
            {STAGES.map((s) => <option key={s.id} value={s.id}>Stage: {s.name}</option>)}
          </Select>
        </div>
        <ol className="hidden grid-cols-7 gap-1 @4xl:grid" aria-label="Stage">
          {STAGES.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => void move(s.id)}
                aria-current={i === at ? "step" : undefined}
                className={cn(
                  "h-9 w-full cursor-pointer whitespace-nowrap rounded-md px-1 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
                  i === at ? "bg-primary text-primary-foreground" : i < at && stage !== "closed-lost" ? "bg-success-soft text-success hover:bg-border" : "bg-muted text-muted-foreground hover:bg-border hover:text-foreground"
                )}
              >
                {s.name}
              </button>
            </li>
          ))}
        </ol>

        {portal && (
          <Notice action={<Button asChild size="sm" variant="outline"><a href={portal.url} target="_blank" rel="noreferrer"><ArrowSquareOut size={16} /> Open portal</a></Button>}>
            {lead.fullName} is now a client.{portal.passcode && <> Their portal passcode is <strong className="font-mono">{portal.passcode}</strong>.</>}
          </Notice>
        )}
        {error && data && <Notice tone="error">{error}</Notice>}
      </header>

      <div className="flex min-h-0 flex-1 flex-col @4xl:flex-row">
        <nav className="flex shrink-0 overflow-x-auto border-b border-border px-2 @4xl:hidden" aria-label="Lead sections">
          {tabs.map((t) => <TabButton key={t.id} on={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</TabButton>)}
        </nav>

        <section aria-label="Details" className={cn("min-h-0 flex-1 overflow-y-auto @4xl:block @4xl:w-[22rem] @4xl:flex-none @4xl:border-r @4xl:border-border", tab !== "details" && "hidden")}>
          {editing && data ? (
            <EditForm data={data} onCancel={() => setEditing(false)} save={async (changes) => { take(await call<LeadDetailData>(`/leads/${leadId}`, "PATCH", changes)); setEditing(false); notify("success", "Changes saved"); }} />
          ) : (
            <Facts lead={lead} team={data?.team} loading={!data} onEdit={() => setEditing(true)} onEmail={canMessage ? () => setTab("email") : undefined} onWhatsApp={canMessage ? () => setTab("whatsapp") : undefined} />
          )}
        </section>

        <div className={cn("min-h-0 min-w-0 flex-1 flex-col @4xl:flex", tab === "details" ? "hidden" : "flex")}>
          <nav className="hidden shrink-0 border-b border-border px-4 @4xl:flex" aria-label="Notes and messages">
            {tabs.filter((t) => !t.onlyNarrow).map((t) => <TabButton key={t.id} on={beside === t.id} onClick={() => setTab(t.id)}>{t.label}</TabButton>)}
          </nav>
          <div className="min-h-0 flex-1">
            {beside === "notes" ? (
              <Notes notes={data?.notes} add={async (content) => {
                const { note } = await call<{ note: LeadDetailData["notes"][number] }>(`/leads/${leadId}/notes`, "POST", { content });
                if (!data) return;
                const next = { ...data, notes: [note, ...data.notes] };
                setSaved({ over: loaded, data: next });
                remember(leadKey(leadId), next);
              }} />
            ) : (
              // A corrected number or address is a different chat, so it starts afresh
              <ConversationPanel key={`${beside}:${beside === "email" ? lead.email : lead.phone}`} embedded source={{ leadId, channel: beside === "email" ? "EMAIL" : "WHATSAPP" }} />
            )}
          </div>
        </div>
      </div>

      {asking === "delete" && (
        <ConfirmDialog title={`Delete ${lead.fullName || "this lead"}?`} message="The lead and its notes are removed for good, and messages waiting to go out are cancelled. This cannot be undone." confirmLabel="Delete lead" cancelLabel="Keep lead" onClose={() => setAsking(undefined)} onConfirm={() => { setAsking(undefined); void remove(); }} />
      )}
      {asking === "convert" && (
        <ConfirmDialog title={`Make ${lead.fullName || "this lead"} a client?`} message={`This creates a client account for ${lead.companyName || lead.fullName}, opens their portal and moves the lead to Closed Won. Nothing is sent to them.`} confirmLabel="Convert to client" cancelLabel="Not now" onClose={() => setAsking(undefined)} onConfirm={() => { setAsking(undefined); void convert(); }} />
      )}
    </div>
  );
}

function TabButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-current={on ? "true" : undefined} onClick={onClick} className={cn("h-12 cursor-pointer whitespace-nowrap border-b-2 px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40", on ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
      {children}
    </button>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap text-sm font-medium text-foreground [overflow-wrap:anywhere]">{children || <span className="font-normal text-muted-foreground">Not given</span>}</dd>
    </div>
  );
}

function CopyButton({ text, what }: { text: string; what: string }) {
  const { notify } = useToast();
  return (
    <button type="button" aria-label={`Copy ${what}`} title={`Copy ${what}`} onClick={() => navigator.clipboard.writeText(text).then(() => notify("success", `Copied the ${what}`), () => notify("error", "Your browser did not allow copying"))} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40">
      <Copy size={16} />
    </button>
  );
}

function Facts({ lead, team, loading, onEdit, onEmail, onWhatsApp }: { lead: LeadRow; team?: LeadDetailData["team"]; loading: boolean; onEdit: () => void; onEmail?: () => void; onWhatsApp?: () => void }) {
  const answers = answersOf(lead);
  const assigned = lead.assignedTo as unknown as string | { _id: string; name?: string } | undefined;
  const owner = typeof assigned === "object" && assigned?.name ? assigned.name : team?.find((t) => t.id === String(assigned))?.name;
  const place = [lead.city, lead.country].filter(Boolean).join(", ");
  const action = "grid size-10 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40";
  return (
    <div className="space-y-6 p-4 sm:px-6 @4xl:py-5">
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-foreground">Details</h3>
          <Button variant="outline" size="sm" className="h-10" onClick={onEdit} disabled={loading}><PencilSimple size={16} /> Edit</Button>
        </div>
        <dl className="space-y-4">
          <div className="flex items-start gap-1">
            <div className="min-w-0 flex-1"><Fact label="Phone">{lead.phone}</Fact></div>
            {lead.phone && <CopyButton text={lead.phone} what="phone number" />}
            {onWhatsApp && <button type="button" className={action} onClick={onWhatsApp} aria-label="Open WhatsApp chat" title="Open WhatsApp chat"><WhatsappLogo size={18} /></button>}
          </div>
          <div className="flex items-start gap-1">
            <div className="min-w-0 flex-1"><Fact label="Email">{lead.email}</Fact></div>
            {lead.email && <CopyButton text={lead.email} what="email address" />}
            {onEmail && lead.email && <button type="button" className={action} onClick={onEmail} aria-label="Open email" title="Open email"><EnvelopeSimple size={18} /></button>}
          </div>
          <Fact label="Company">{lead.companyName}</Fact>
          <Fact label="Location">{place}</Fact>
          <Fact label="Estimated budget">{lead.estimatedBudget ? rupees(lead.estimatedBudget) : ""}</Fact>
          <Fact label="Assigned to">{loading && !owner ? "..." : owner || "Nobody yet"}</Fact>
          <Fact label="Came from">{sourceLabel(lead.source)}</Fact>
          <Fact label="Received">{dateTime(lead.createdAt)}</Fact>
          {lead.requirementsMessage && <Fact label="Requirements">{lead.requirementsMessage}</Fact>}
        </dl>
      </div>
      {(answers.length > 0 || lead.tzarData?.resumeUrl) && (
        <div className="border-t border-border pt-5">
          <h3 className="mb-3 text-base font-semibold text-foreground">Their answers</h3>
          <dl className="space-y-4">
            {answers.map((a) => <Fact key={a.label} label={a.label}>{a.value}</Fact>)}
          </dl>
          {lead.tzarData?.resumeUrl && /^https?:\/\//i.test(lead.tzarData.resumeUrl) && (
            <Button asChild variant="outline" className="mt-4"><a href={lead.tzarData.resumeUrl} target="_blank" rel="noreferrer"><FileText size={18} /> Open résumé</a></Button>
          )}
        </div>
      )}
    </div>
  );
}

function EditForm({ data, save, onCancel }: { data: LeadDetailData; save: (changes: Record<string, unknown>) => Promise<void>; onCancel: () => void }) {
  const { lead, team } = data;
  const [start] = React.useState(() => ({
    fullName: lead.fullName ?? "",
    phone: lead.phone ?? "",
    email: lead.email ?? "",
    companyName: lead.companyName ?? "",
    city: lead.city ?? "",
    country: lead.country ?? "",
    estimatedBudget: lead.estimatedBudget ? String(lead.estimatedBudget) : "",
    assignedTo: lead.assignedTo ? String(lead.assignedTo) : "",
    requirementsMessage: lead.requirementsMessage ?? "",
  }));
  const [form, setForm] = React.useState(start);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string>();
  type Key = keyof typeof start;
  const bind = (key: Key) => ({
    id: `lead-${key}`,
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      setProblem(undefined);
      setForm((f) => ({ ...f, [key]: e.target.value }));
    },
  });
  const contactChanged = form.phone !== start.phone || form.email !== start.email;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    // Only what was changed, so two people editing the same lead do not undo each other
    const changes: Record<string, unknown> = {};
    for (const key of Object.keys(start) as Key[]) if (form[key] !== start[key]) changes[key] = key === "estimatedBudget" ? Number(form[key] || 0) : form[key];
    if (!Object.keys(changes).length) return onCancel();
    if (!form.fullName.trim()) return setProblem("Enter a name");
    setBusy(true);
    try {
      await save(changes);
    } catch (err) {
      setProblem(say(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex min-h-full flex-col" aria-label="Edit lead">
      <div className="flex-1 space-y-4 p-4 sm:px-6 @4xl:py-5">
        <h3 className="text-base font-semibold text-foreground">Edit details</h3>
        <Field label="Full name" htmlFor="lead-fullName" required><Input {...bind("fullName")} autoFocus maxLength={120} /></Field>
        <Field label="Phone" htmlFor="lead-phone"><Input {...bind("phone")} type="tel" maxLength={40} /></Field>
        <Field label="Email" htmlFor="lead-email"><Input {...bind("email")} type="text" inputMode="email" maxLength={200} /></Field>
        {contactChanged && <p className="text-sm text-muted-foreground">Scheduled messages and follow-ups to the old number or address will be cancelled.</p>}
        <Field label="Company" htmlFor="lead-companyName"><Input {...bind("companyName")} maxLength={200} /></Field>
        <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
          <Field label="City" htmlFor="lead-city"><Input {...bind("city")} maxLength={120} /></Field>
          <Field label="Country" htmlFor="lead-country"><Input {...bind("country")} maxLength={120} /></Field>
        </div>
        <Field label="Estimated budget (₹)" htmlFor="lead-estimatedBudget"><Input {...bind("estimatedBudget")} type="number" min={0} inputMode="numeric" /></Field>
        <Field label="Assigned to" htmlFor="lead-assignedTo">
          <Select {...bind("assignedTo")}>
            <option value="">Nobody</option>
            {form.assignedTo && !team.some((t) => t.id === form.assignedTo) && <option value={form.assignedTo}>Someone who has left the team</option>}
            {team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </Field>
        <Field label="Requirements" htmlFor="lead-requirementsMessage"><Textarea {...bind("requirementsMessage")} rows={5} maxLength={5000} /></Field>
      </div>
      <div className="sticky bottom-0 space-y-3 border-t border-border bg-card p-4 sm:px-6">
        {problem && <Notice tone="error">{problem}</Notice>}
        <div className="flex gap-2">
          <Button type="submit" className="h-11 flex-1" disabled={busy}>{busy && <SpinnerGap size={18} className="animate-spin" />} Save changes</Button>
          <Button type="button" variant="outline" className="h-11" onClick={onCancel} disabled={busy}>Cancel</Button>
        </div>
      </div>
    </form>
  );
}

function Notes({ notes, add }: { notes?: LeadDetailData["notes"]; add: (text: string) => Promise<void> }) {
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string>();
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!text.trim()) return setProblem("Write a note first");
    setBusy(true);
    setProblem(undefined);
    try {
      await add(text.trim());
      setText("");
    } catch (err) {
      setProblem(say(err));
    }
    setBusy(false);
  };
  return (
    <div className="h-full overflow-y-auto p-4 sm:px-6">
      <form onSubmit={submit} className="space-y-2">
        <Field label="Add a note" htmlFor="lead-note">
          <Textarea id="lead-note" rows={3} value={text} maxLength={5000} placeholder="What happened on the call, or what to do next" onChange={(e) => { setText(e.target.value); setProblem(undefined); }} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void submit(); }} />
        </Field>
        {problem && <Notice tone="error">{problem}</Notice>}
        <Button type="submit" className="h-11 sm:h-10" disabled={busy}>{busy && <SpinnerGap size={18} className="animate-spin" />} Save note</Button>
      </form>
      <h3 className="mb-1 mt-6 text-base font-semibold text-foreground">History</h3>
      {!notes ? (
        <div className="space-y-3 pt-2"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>
      ) : notes.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">Nothing recorded yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {notes.map((n) => (
            <li key={n.id} className="py-3">
              <p className="whitespace-pre-wrap text-sm text-foreground [overflow-wrap:anywhere]">{n.text}</p>
              <p className="mt-1 text-xs text-muted-foreground">{[n.by || "CRM", dateTime(n.at)].join(", ")}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
