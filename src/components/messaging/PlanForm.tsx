"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CaretDown, Plus, SpinnerGap, Trash } from "@phosphor-icons/react";
import type { FollowUpStep } from "@/models/FollowUpPlan";
import type { SenderView, TemplateView } from "@/lib/messaging/types";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { fillText } from "@/lib/messaging/personalise";
import { cn } from "@/lib/utils";
import { api, errorText } from "./api";
import { FIELD_HINT } from "./Composer";
import { stepWhen, type PlanView } from "./FollowUps";
import { FormCard, FormPage } from "./forms";
import { emptyChoice, MessagePreview, TemplateFields, templateReady, templateText, toDraft, type TemplateChoice } from "./TemplateFields";
import { brandLabel, channelLabel, Notice, useLoad } from "./shared";

interface Step {
  key: number;
  amount: string;
  unit: "hours" | "days";
  choice: TemplateChoice;
  subject: string;
  body: string;
  /** The saved template is no longer approved */
  lost?: string;
}

const SAMPLE = { fullName: "Asha Rao", interestedServices: ["website-development"] };
let nextKey = 1;
const blank = (hours: number): Step => ({ key: nextKey++, amount: String(hours % 24 ? hours : hours / 24), unit: hours && hours % 24 ? "hours" : "days", choice: emptyChoice, subject: "", body: "" });

function fromSaved(s: FollowUpStep, templates: TemplateView[]): Step {
  const t = templates.find((x) => x.name === s.templateName && x.language === s.templateLanguage && x.status === "APPROVED");
  return {
    ...blank(s.afterHours),
    choice: t ? { template: t, variables: s.variables?.map(({ key, source, text }) => ({ key, source, text })) ?? [], fileLink: s.fileLink } : emptyChoice,
    lost: s.templateName && !t ? s.templateName : undefined,
    subject: s.subject ?? "",
    body: s.body ?? "",
  };
}

export function PlanForm({ id }: { id?: string }) {
  const load = React.useCallback(
    async (signal: AbortSignal) => {
      const [{ senders }, plan] = await Promise.all([
        api<{ senders: SenderView[] }>("GET", "/senders", undefined, signal),
        id ? api<{ plan: PlanView }>("GET", `/plans/${id}`, undefined, signal).then((r) => r.plan) : undefined,
      ]);
      const templates = plan?.channel === "WHATSAPP" ? (await api<{ templates: TemplateView[] }>("GET", `/templates?business=${plan.business}`, undefined, signal)).templates : [];
      return { senders, plan, templates };
    },
    [id]
  );
  const { data, error } = useLoad(load);
  return (
    <FormPage title={id ? "Edit follow-up plan" : "New follow-up plan"} back={{ href: "/messages/follow-ups", label: "Follow-ups" }}>
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Skeleton className="h-96 w-full" />}
      {data && !data.plan && data.senders.length === 0 && <Notice action={<Link href="/messages/senders" className="font-medium underline underline-offset-4">Open senders</Link>}>No WhatsApp number or email address is connected yet. The owner can connect one.</Notice>}
      {data && (data.plan || data.senders.length > 0) && <Form {...data} />}
    </FormPage>
  );
}

function Form({ senders, plan, templates }: { senders: SenderView[]; plan?: PlanView; templates: TemplateView[] }) {
  const router = useRouter();
  const { notify } = useToast();
  const [name, setName] = React.useState(plan?.name ?? "");
  const [who, setWho] = React.useState(plan ? `${plan.business}:${plan.channel}` : `${senders[0].business}:${senders[0].channel}`);
  const [business, channel] = who.split(":") as [string, "WHATSAPP" | "EMAIL"];
  const [autoStart, setAutoStart] = React.useState(plan?.autoStart ?? false);
  const [isActive, setIsActive] = React.useState(plan?.isActive ?? true);
  const [steps, setSteps] = React.useState<Step[]>(() => (plan ? plan.steps.map((s) => fromSaved(s, templates)) : [blank(24)]));
  // A saved plan starts folded, so the whole plan can be read at a glance
  const [open, setOpen] = React.useState<number[]>(() => (plan ? [] : steps.map((s) => s.key)));
  const toggle = (key: number) => setOpen((o) => (o.includes(key) ? o.filter((k) => k !== key) : [...o, key]));
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);
  const change = (i: number, patch: Partial<Step>) => setSteps(steps.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const hours = (s: Step) => Number(s.amount) * (s.unit === "days" ? 24 : 1);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (name.trim().length < 2) return setError("Give the plan a name");
    for (const [i, s] of steps.entries()) {
      const n = `Message ${i + 1}`;
      const wrong = (text: string) => {
        setOpen((o) => [...new Set([...o, s.key])]);
        setError(text);
      };
      if (s.amount.trim() === "" || !(hours(s) >= 0)) return wrong(`${n}: enter when it goes out`);
      if (i && hours(s) <= hours(steps[i - 1])) return wrong(`${n} must go out later than message ${i}`);
      if (channel === "WHATSAPP" && !templateReady(s.choice, "link")) return wrong(`${n}: ${s.choice.template ? "fill in the blanks and the file link" : "choose a template"}`);
      if (channel === "EMAIL" && (!s.subject.trim() || !s.body.trim())) return wrong(`${n}: write the subject and the message`);
    }
    setBusy(true);
    const body = {
      name,
      business,
      channel,
      autoStart,
      isActive,
      steps: steps.map((s) => ({ afterHours: hours(s), ...(channel === "WHATSAPP" ? toDraft(s.choice) : { subject: s.subject, body: s.body }) })),
    };
    try {
      await api(plan ? "PUT" : "POST", plan ? `/plans/${plan._id}` : "/plans", body);
      notify("success", "Plan saved");
      router.push("/messages/follow-ups");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const check = "flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm text-foreground";
  const lead = { ...SAMPLE, business };
  /** What a folded message says about itself. */
  const inShort = (s: Step) => (channel === "WHATSAPP" ? templateText(s.choice, lead) : fillText(s.subject, lead)) || "Nothing chosen yet";
  return (
    <form onSubmit={save} onChange={() => setError(undefined)} noValidate className="max-w-4xl space-y-4">
      <FormCard title="Plan">
        <div className="grid gap-4 md:grid-cols-2 [&>*]:min-w-0">
          <Field label="Plan name" htmlFor="plan-name" required><Input id="plan-name" className="h-11" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Website enquiry follow-up" /></Field>
          <Field label="Send from" htmlFor="plan-sender" hint={plan ? "The brand and channel of a saved plan cannot change." : undefined}>
            <Select id="plan-sender" className="h-11" value={who} disabled={Boolean(plan)} onChange={(e) => { setWho(e.target.value); setSteps(steps.map((s) => ({ ...s, choice: emptyChoice }))); }}>
              {plan ? <option value={who}>{brandLabel(business)}, {channelLabel(channel)}</option> : senders.map((s) => <option key={s._id} value={`${s.business}:${s.channel}`}>{brandLabel(s.business)}, {channelLabel(s.channel)}: {s.address}</option>)}
            </Select>
          </Field>
        </div>
        <div>
          <label className={check}><input type="checkbox" className="mt-0.5 size-4 accent-(--primary)" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> <span>Plan is on</span></label>
          <label className={check}>
            <input type="checkbox" className="mt-0.5 size-4 accent-(--primary)" checked={autoStart} onChange={(e) => setAutoStart(e.target.checked)} />
            <span>Start by itself for every new website lead of {brandLabel(business)}<span className="block text-muted-foreground">Leads already in the CRM are not included. You can start it for them from the pipeline.</span></span>
          </label>
        </div>
        {plan && plan.people > 0 && <Notice>People already in this plan keep the messages they were given when they started.</Notice>}
      </FormCard>

      <div>
        <h2 className="text-base font-semibold text-foreground">Messages</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">Time is counted from when the plan starts. Messages go out between 9 am and 8 pm, except one sent straight away. The rest stop when the person replies on WhatsApp.</p>
      </div>
      <ol className="space-y-3">
        {steps.map((s, i) => {
          const shown = open.includes(s.key);
          const when = s.amount.trim() === "" || !(hours(s) >= 0) ? "No time set" : stepWhen(hours(s));
          return (
            <li key={s.key} className="rounded-xl border border-border bg-card shadow-xs">
              <button type="button" aria-expanded={shown} aria-controls={`step-${s.key}`} onClick={() => toggle(s.key)} className="flex w-full cursor-pointer items-center gap-3 rounded-xl p-4 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:px-5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted font-semibold tabular-nums text-foreground" aria-hidden="true">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-foreground"><span className="sr-only">Message {i + 1}: </span>{when}</span>
                  {!shown && <span className="mt-0.5 line-clamp-2 text-muted-foreground [overflow-wrap:anywhere]">{s.lost && !s.choice.template ? "Its template is no longer approved. Choose another one." : inShort(s)}</span>}
                </span>
                <CaretDown size={18} className={cn("shrink-0 text-muted-foreground transition-transform", shown && "rotate-180")} aria-hidden="true" />
              </button>
              {shown && (
                <div id={`step-${s.key}`} className="space-y-4 border-t border-border p-4 sm:p-5">
                  <div className="grid max-w-sm grid-cols-2 gap-3">
                    <Field label="Goes out after" htmlFor={`step-${s.key}-amount`}><Input id={`step-${s.key}-amount`} className="h-11" type="number" min={0} step={1} value={s.amount} onChange={(e) => change(i, { amount: e.target.value })} /></Field>
                    <Field label="Unit" htmlFor={`step-${s.key}-unit`}><Select id={`step-${s.key}-unit`} className="h-11" value={s.unit} onChange={(e) => change(i, { unit: e.target.value as Step["unit"] })}><option value="hours">Hours</option><option value="days">Days</option></Select></Field>
                  </div>
                  {i === 0 && <p className="text-sm text-muted-foreground">Use 0 to send it straight away, as a welcome message.</p>}
                  {s.lost && !s.choice.template && <Notice tone="warning">The template {s.lost.replace(/_/g, " ")} is no longer approved. Choose another one.</Notice>}
                  {channel === "WHATSAPP" ? (
                    <TemplateFields business={business} value={s.choice} onChange={(choice) => change(i, { choice })} lead={lead} fileMode="link" idPrefix={`step-${s.key}`} />
                  ) : (
                    <>
                      <Field label="Subject" htmlFor={`step-${s.key}-subject`}><Input id={`step-${s.key}-subject`} className="h-11" value={s.subject} maxLength={200} onChange={(e) => change(i, { subject: e.target.value })} /></Field>
                      <Field label="Message" htmlFor={`step-${s.key}-body`} hint={FIELD_HINT}><Textarea id={`step-${s.key}-body`} rows={6} value={s.body} onChange={(e) => change(i, { body: e.target.value })} /></Field>
                      {(s.subject || s.body) && (
                        <MessagePreview title={`Preview for ${SAMPLE.fullName}`}>
                          <p className="font-semibold [overflow-wrap:anywhere]">{fillText(s.subject, lead)}</p>
                          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{fillText(s.body, lead)}</p>
                        </MessagePreview>
                      )}
                    </>
                  )}
                  {steps.length > 1 && <Button type="button" variant="ghost" className="-ml-3 h-11 px-3 text-destructive hover:text-destructive" onClick={() => setSteps(steps.filter((_, n) => n !== i))}><Trash size={16} /> Remove message {i + 1}</Button>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {steps.length < 10 && (
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={() => {
            const next = blank(Math.max(24, (hours(steps.at(-1)!) || 0) + 48));
            setSteps([...steps, next]);
            setOpen((o) => [...o, next.key]);
          }}
        >
          <Plus size={18} /> Add message
        </Button>
      )}

      <div className="sticky bottom-16 z-10 space-y-3 rounded-xl border border-border bg-card p-3 shadow-md md:bottom-4">
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <Button asChild variant="outline" className="h-11"><Link href="/messages/follow-ups">Cancel</Link></Button>
          <Button type="submit" className="h-11" disabled={busy}>{busy && <SpinnerGap size={18} className="animate-spin" />} Save plan</Button>
        </div>
      </div>
    </form>
  );
}
