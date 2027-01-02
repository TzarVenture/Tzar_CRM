"use client";

import * as React from "react";
import { isPast } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SpinnerGap } from "@phosphor-icons/react";
import type { SenderView } from "@/lib/messaging/types";
import { fillText } from "@/lib/messaging/personalise";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { api, errorText, type UploadedFile } from "./api";
import { FIELD_HINT } from "./Composer";
import { FilePicker } from "./FilePicker";
import { readPicked } from "./picked-leads";
import { FormCard, FormPage } from "./forms";
import { emptyChoice, MessagePreview, TemplateFields, TemplatePreview, templateReady, toDraft, type TemplateChoice } from "./TemplateFields";
import { brandLabel, channelLabel, longTime, Notice, STAGES, toLocalInput, useLoad } from "./shared";

interface AudienceCount {
  recipients: number;
  matched: number;
  tooMany: boolean;
  skipped: { invalid: number; optedOut: number; duplicate: number };
  invalidExamples: { id: string; name: string; value: string; reason: string }[];
  sample: { name: string; service: string; contact: string }[];
}

const SOURCES = [
  { value: "WEBSITE", label: "Website enquiries" },
  { value: "META_LEAD_AD", label: "Meta ads" },
  { value: "WHATSAPP_INBOUND", label: "WhatsApp messages" },
  { value: "MANUAL", label: "Added by the team" },
  { value: "ALL", label: "All leads" },
];

export const DAILY_LIMIT: Record<string, number> = { TIER_50: 50, TIER_250: 250, TIER_1K: 1000, TIER_2K: 2000, TIER_10K: 10_000, TIER_100K: 100_000 };

const dayStart = (d: string) => new Date(`${d}T00:00:00`).toISOString();
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999`).toISOString();

export function BulkForm() {
  const loadSenders = React.useCallback((signal: AbortSignal) => api<{ senders: SenderView[] }>("GET", "/senders", undefined, signal), []);
  const { data, error } = useLoad(loadSenders);
  const senders = data?.senders;
  return (
    <FormPage title="New bulk message" back={{ href: "/messages/bulk", label: "Bulk messages" }}>
      {error && <Notice tone="error">{error}</Notice>}
      {!senders && !error && <Skeleton className="h-96 w-full" />}
      {senders?.length === 0 && (
        <Notice action={<Link href="/messages/senders" className="font-medium underline underline-offset-4">Open senders</Link>}>
          No WhatsApp number or email address is connected yet, so nothing can be sent. The owner can connect one.
        </Notice>
      )}
      {senders && senders.length > 0 && <Form senders={senders} />}
    </FormPage>
  );
}

function Form({ senders }: { senders: SenderView[] }) {
  const router = useRouter();
  const { notify } = useToast();
  const [picked, setPicked] = React.useState(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("picked") ? readPicked() : undefined));
  const [senderId, setSenderId] = React.useState(senders[0]._id);
  const sender = senders.find((s) => s._id === senderId);
  const [name, setName] = React.useState("");
  const [source, setSource] = React.useState("WEBSITE");
  const [stages, setStages] = React.useState<string[]>([]);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [choice, setChoice] = React.useState<TemplateChoice>(emptyChoice);
  const [subject, setSubject] = React.useState("");
  const [body, setBody] = React.useState("");
  const [file, setFile] = React.useState<UploadedFile>();
  const [later, setLater] = React.useState<string>();
  const [error, setError] = React.useState<string>();
  const [uploading, setUploading] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [requestId, setRequestId] = React.useState(() => crypto.randomUUID());

  const badDates = Boolean(from && to && from > to);
  const audience = React.useMemo(
    () => (picked ? { source: "ALL", stages: [], leadIds: picked } : { source, stages, ...(from ? { from: dayStart(from) } : {}), ...(to ? { to: dayEnd(to) } : {}) }),
    [picked, source, stages, from, to]
  );
  const business = sender?.business;
  const channel = sender?.channel;
  const loadCount = React.useCallback(
    async (signal: AbortSignal) => (business && !badDates ? api<AudienceCount>("POST", "/campaigns/audience", { business, channel, audience }, signal) : undefined),
    [business, channel, audience, badDates]
  );
  const { data: count, error: countError, loading: counting, reload: recount } = useLoad(loadCount);

  const sample = count?.sample[0];
  const lead = { fullName: sample?.name ?? "Asha Rao", business: business ?? "tzar", interestedServices: sample?.service ? [sample.service] : [] };
  const limit = sender?.messagingLimit ? DAILY_LIMIT[sender.messagingLimit] : undefined;
  const overLimit = Boolean(limit && count && count.recipients > limit);

  const review = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (!sender) return setError("Choose who it is sent from");
    if (sender.blockedReason) return setError(`${sender.blockedReason}. Fix this under Senders first`);
    if (name.trim().length < 2) return setError("Give this bulk message a name");
    if (badDates) return setError("The first date must be before the last date");
    if (uploading) return setError("Wait for the file to finish uploading");
    if (channel === "WHATSAPP" && !templateReady(choice)) return setError(choice.template ? "Fill in the blanks and attach the file this template needs" : "Choose a template");
    if (channel === "EMAIL" && (!subject.trim() || !body.trim())) return setError("Write the subject and the message");
    if (counting || !count) return setError("Still counting the people. Try again in a moment");
    if (!count.recipients) return setError("Nobody matches these filters");
    if (count.tooMany) return setError("One bulk message can reach up to 5,000 leads. Narrow the filters");
    if (later !== undefined && (!later || isPast(new Date(later)))) return setError("Pick a time in the future");
    setConfirming(true);
  };

  const send = async () => {
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>("POST", "/campaigns", {
        requestId,
        name,
        business,
        channel,
        audience,
        expected: count!.recipients,
        draft: channel === "WHATSAPP" ? toDraft(choice) : { subject, text: body, ...(file ? { uploadId: file.id } : {}) },
        ...(later ? { dueAt: new Date(later).toISOString() } : {}),
      });
      notify("success", later ? "Bulk message scheduled" : "Sending has started");
      router.push(`/messages/bulk/${id}`);
    } catch (err) {
      setConfirming(false);
      setBusy(false);
      setError(errorText(err));
      void recount();
    }
  };
  /** A changed message is a new message; an unchanged one may be retried safely. */
  const edit = <A,>(fn: (a: A) => void) => (a: A) => {
    setRequestId(crypto.randomUUID());
    fn(a);
  };

  const total = count?.recipients ?? 0;
  const many = `${total.toLocaleString("en-IN")} ${total === 1 ? "person" : "people"}`;
  const left = count?.skipped;
  const leftOut = left
    ? [
        left.invalid && `${left.invalid} without a usable ${channel === "EMAIL" ? "email" : "phone number"}`,
        left.duplicate && `${left.duplicate} repeated`,
        left.optedOut && `${left.optedOut} who opted out or whose address does not work`,
      ].filter(Boolean)
    : [];
  // While a new count is on its way the old number would be wrong, so it is never shown
  const reach = counting ? "Counting people" : count ? many : "Not counted yet";
  const goesOut = later === undefined ? "now" : later ? longTime(new Date(later).toISOString()) : "no time picked";
  const emailPreview = (
    <MessagePreview title={`Preview for ${lead.fullName}`}>
      <p className="font-semibold [overflow-wrap:anywhere]">{fillText(subject, lead) || "Your subject"}</p>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{fillText(body, lead) || "Your message"}</p>
      {file && <p className="truncate rounded-md bg-muted px-3 py-2 text-muted-foreground">{file.fileName}</p>}
      <p className="text-xs text-muted-foreground">An unsubscribe link is added at the end.</p>
    </MessagePreview>
  );
  const choiceBox = "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-input px-3 py-2 text-sm text-foreground hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-muted has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/40";

  return (
    <form onSubmit={review} onChange={() => setError(undefined)} noValidate className="@container">
      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <FormCard title="Name and sender">
            <div className="grid gap-4 @2xl:grid-cols-2">
              <Field label="Name" htmlFor="bulk-name" required hint="Only your team sees this.">
                <Input id="bulk-name" className="h-11" value={name} maxLength={100} onChange={(e) => edit(setName)(e.target.value)} placeholder="January website offer" />
              </Field>
              <Field label="Send from" htmlFor="bulk-sender" required>
                <Select
                  id="bulk-sender"
                  className="h-11"
                  value={senderId}
                  onChange={(e) => {
                    edit(setSenderId)(e.target.value);
                    setChoice(emptyChoice);
                    setFile(undefined);
                  }}
                >
                  {senders.map((s) => (
                    <option key={s._id} value={s._id}>
                      {brandLabel(s.business)}, {channelLabel(s.channel)}: {s.address}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {sender?.blockedReason && <Notice tone="error">{sender.blockedReason}. The owner can fix this under Senders.</Notice>}
          </FormCard>

          <FormCard title="Who gets it" description={picked ? undefined : `Only leads of ${brandLabel(business ?? "")}. A person who enquired twice gets one message.`}>
            {picked ? (
              <Notice action={<button type="button" className="min-h-11 cursor-pointer font-medium underline underline-offset-4" onClick={() => edit(setPicked)(undefined)}>Use filters instead</button>}>
                {picked.length} {picked.length === 1 ? "lead" : "leads"} picked in the pipeline.
                {count && count.matched < picked.length && ` ${picked.length - count.matched} of them are not leads of ${brandLabel(business ?? "")}, so they are left out here.`}
              </Notice>
            ) : (
              <>
                <div className="grid gap-4 @2xl:grid-cols-3 [&>*]:min-w-0">
                  <Field label="Came from" htmlFor="bulk-source">
                    <Select id="bulk-source" className="h-11" value={source} onChange={(e) => edit(setSource)(e.target.value)}>
                      {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </Select>
                  </Field>
                  <Field label="Received from" htmlFor="bulk-from"><Input id="bulk-from" className="h-11" type="date" value={from} onChange={(e) => edit(setFrom)(e.target.value)} /></Field>
                  <Field label="Received until" htmlFor="bulk-to"><Input id="bulk-to" className="h-11" type="date" value={to} onChange={(e) => edit(setTo)(e.target.value)} /></Field>
                </div>
                <fieldset>
                  <legend className="text-sm font-medium text-foreground">Stage</legend>
                  <p className="mt-0.5 text-sm text-muted-foreground">{stages.length ? "Only the stages you ticked." : "Every stage is included. Tick some to narrow it down."}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {STAGES.map((s) => (
                      <label key={s.id} className={choiceBox}>
                        <input
                          type="checkbox"
                          className="size-4 accent-(--primary)"
                          checked={stages.includes(s.id)}
                          onChange={(e) => edit(setStages)(e.target.checked ? [...stages, s.id] : stages.filter((x) => x !== s.id))}
                        />
                        {s.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </>
            )}
            {badDates && <Notice tone="error">The first date must be before the last date.</Notice>}
            {countError && <Notice tone="error" action={<Button type="button" size="sm" variant="outline" onClick={() => void recount()}>Count again</Button>}>{countError}</Notice>}
            {!countError && !badDates && (
              <div aria-live="polite" className="space-y-2 border-t border-border pt-4 text-sm">
                <p className="text-foreground"><span className="text-base font-semibold">{reach}</span>{!counting && count && " will get this."}</p>
                {!counting && count && leftOut.length > 0 && <p className="text-muted-foreground">Left out: {leftOut.join(", ")}.</p>}
                {!counting && count && count.invalidExamples.length > 0 && (
                  <details>
                    <summary className="min-h-8 cursor-pointer font-medium text-foreground">See details that need fixing</summary>
                    <ul className="mt-1 space-y-1 text-muted-foreground [overflow-wrap:anywhere]">
                      {count.invalidExamples.map((x) => (
                        <li key={x.id}><Link href={`/pipeline/${x.id}`} target="_blank" className="text-foreground underline underline-offset-4">{x.name}</Link>: {x.value}. {x.reason}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {!counting && overLimit && (
                  <Notice tone="warning">
                    WhatsApp lets this number start {limit!.toLocaleString("en-IN")} new conversations in 24 hours. Messages above that are likely to fail. Narrow the filters, for example by date, and send the rest on another day.
                  </Notice>
                )}
              </div>
            )}
          </FormCard>

          <FormCard title="Message">
            {channel === "WHATSAPP" ? (
              <TemplateFields key={senderId} business={business!} value={choice} onChange={edit(setChoice)} lead={lead} onBusy={setUploading} idPrefix="bulk" previewClass="@4xl:hidden" />
            ) : (
              <>
                <Field label="Subject" htmlFor="bulk-subject" required><Input id="bulk-subject" className="h-11" value={subject} maxLength={200} onChange={(e) => edit(setSubject)(e.target.value)} /></Field>
                <Field label="Message" htmlFor="bulk-body" required hint={FIELD_HINT}><Textarea id="bulk-body" rows={8} value={body} onChange={(e) => edit(setBody)(e.target.value)} /></Field>
                <FilePicker key={senderId} value={file} onChange={edit(setFile)} business={business!} channel="EMAIL" onBusy={setUploading} />
                {(subject || body) && <div className="@4xl:hidden">{emailPreview}</div>}
              </>
            )}
          </FormCard>

          <FormCard title="When it goes out">
            <div role="radiogroup" aria-label="When it goes out" className="grid gap-2 @md:grid-cols-2">
              <label className={choiceBox}><input type="radio" name="when" className="size-4 accent-(--primary)" checked={later === undefined} onChange={() => edit(setLater)(undefined)} /> Send now</label>
              <label className={choiceBox}><input type="radio" name="when" className="size-4 accent-(--primary)" checked={later !== undefined} onChange={() => edit(setLater)(toLocalInput(new Date(Date.now() + 3_600_000)))} /> Send later</label>
            </div>
            {later !== undefined && <Field label="Date and time" htmlFor="bulk-later" className="max-w-xs"><Input id="bulk-later" className="h-11" type="datetime-local" min={toLocalInput(new Date())} value={later} onChange={(e) => edit((v: string) => setLater(v))(e.target.value)} /></Field>}
          </FormCard>
        </div>

        {/* Beside the form when there is room. Otherwise the bar at the bottom says the same in one line */}
        <aside aria-label="Summary" className="sticky top-[calc(var(--header-height)+1rem)] hidden max-h-[calc(100dvh-var(--header-height)-2rem)] space-y-4 overflow-y-auto rounded-xl border border-border bg-card p-4 text-sm shadow-xs @4xl:block">
          <div>
            <p className="text-2xl font-semibold tracking-tight text-foreground">{reach}</p>
            <p className="mt-1 text-muted-foreground">{channelLabel(channel ?? "")} from {brandLabel(business ?? "")}, {goesOut}</p>
          </div>
          {channel === "EMAIL" ? emailPreview : choice.template ? <TemplatePreview template={choice.template} variables={choice.variables} lead={lead} fileName={choice.file?.fileName} /> : <p className="rounded-lg bg-muted p-3 text-muted-foreground">Choose a template to see the message here.</p>}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="space-y-2">
            <Button type="submit" className="h-11 w-full">Check and send</Button>
            <Button asChild variant="ghost" className="h-11 w-full"><Link href="/messages/bulk">Cancel</Link></Button>
          </div>
        </aside>
      </div>

      <div className="sticky bottom-16 z-10 mt-4 space-y-3 rounded-xl border border-border bg-card p-3 shadow-md md:bottom-4 @4xl:hidden">
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-sm"><span className="block font-semibold text-foreground">{reach}</span><span className="block text-muted-foreground first-letter:uppercase">{goesOut}</span></p>
          <div className="flex shrink-0 gap-2">
            <Button asChild variant="outline" className="hidden h-11 sm:inline-flex"><Link href="/messages/bulk">Cancel</Link></Button>
            <Button type="submit" className="h-11">Check and send</Button>
          </div>
        </div>
      </div>

      <Dialog open={confirming} onOpenChange={(o) => !busy && setConfirming(o)}>
        <DialogContent className="space-y-4">
          <DialogHeader>
            <DialogTitle>{later ? "Schedule" : "Send"} to {count?.recipients.toLocaleString("en-IN")} {count?.recipients === 1 ? "person" : "people"}?</DialogTitle>
            <DialogDescription>
              From {sender?.displayName} ({sender?.address}) by {channelLabel(channel ?? "")}, {later ? longTime(new Date(later).toISOString()) : "now"}. Messages that have gone out cannot be called back.
            </DialogDescription>
          </DialogHeader>
          {channel === "WHATSAPP" && <p className="text-sm text-muted-foreground">Meta charges for each {choice.template?.category.toLowerCase()} message delivered.</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirming(false)}>Go back</Button>
            <Button type="button" disabled={busy} onClick={send}>
              {busy && <SpinnerGap size={18} className="animate-spin" />}
              {later ? "Schedule message" : `Send to ${count?.recipients.toLocaleString("en-IN")}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
