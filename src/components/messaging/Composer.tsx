"use client";

import * as React from "react";
import { isPast } from "date-fns";
import { CalendarBlank, PaperPlaneRight, SpinnerGap } from "@phosphor-icons/react";
import type { ThreadView } from "@/lib/messaging/types";
import { fillText, LEAD_FIELDS } from "@/lib/messaging/personalise";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { api, errorText, type UploadedFile } from "./api";
import { FilePicker } from "./FilePicker";
import { emptyChoice, TemplateFields, templateReady, toDraft, type TemplateChoice } from "./TemplateFields";
import { channelLabel, longTime, Notice, toLocalInput } from "./shared";

type Channel = "WHATSAPP" | "EMAIL";

const tab = (active: boolean) =>
  `h-9 cursor-pointer rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40 ${active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`;

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg bg-muted p-1">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={tab(value === o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Writes and sends one message. Only offers what WhatsApp or email will really accept right now. */
export function Composer({ view, onSent, startWith }: { view: ThreadView; onSent: () => void; startWith?: Channel }) {
  const { notify } = useToast();
  const usable = view.channels.filter((c) => !c.unavailable && !(c.channel === "WHATSAPP" && c.optedOut));
  const [picked, setPicked] = React.useState<Channel | undefined>(startWith);
  const channel = (usable.find((c) => c.channel === picked) ?? (picked && !usable.length ? undefined : usable[0]))?.channel;
  const state = view.channels.find((c) => c.channel === channel);
  const open = Boolean(state?.windowEndsAt);

  const [wantTemplate, setWantTemplate] = React.useState(false);
  const [text, setText] = React.useState("");
  const [subject, setSubject] = React.useState("");
  const [file, setFile] = React.useState<UploadedFile>();
  const [choice, setChoice] = React.useState<TemplateChoice>(emptyChoice);
  const [later, setLater] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  // On a phone the email and template forms would hide the conversation, so they open when asked for
  const [formOpen, setFormOpen] = React.useState(() => Boolean(startWith) || !view.messages.length || window.matchMedia("(min-width: 1024px)").matches);
  const [error, setError] = React.useState<string>();
  // The same id is used until this message is accepted, so pressing Send again after a lost connection is safe
  const requestId = React.useRef<string>(undefined);

  const template = channel === "WHATSAPP" && (!open || wantTemplate);
  const lead = { fullName: view.name, business: view.business, interestedServices: view.lead?.service ? [view.lead.service] : [] };

  const switchChannel = (c: Channel) => {
    setPicked(c);
    setFile(undefined);
    setError(undefined);
    setLater(undefined);
  };

  if (!channel) {
    const reasons = view.channels.map((c) => `${channelLabel(c.channel)}: ${c.unavailable ?? "this person asked not to be messaged"}`);
    return (
      <div className="space-y-1 border-t border-border p-4 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">You can&apos;t message this person right now</p>
        {reasons.map((r) => (
          <p key={r}>{r}.</p>
        ))}
      </div>
    );
  }
  const missing = picked && picked !== channel ? view.channels.find((c) => c.channel === picked) : undefined;

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setError(undefined);
    if (uploading) return setError("Wait for the file to finish uploading");
    if (template && !templateReady(choice)) return setError(choice.template ? "Fill in the blanks and attach the file this template needs" : "Choose a template");
    if (channel === "EMAIL" && !subject.trim()) return setError("Add a subject");
    if (!template && !text.trim() && !(file && channel === "WHATSAPP")) return setError("Write a message first");
    if (later !== undefined && (!later || isPast(new Date(later)))) return setError("Pick a time in the future");

    setBusy(true);
    requestId.current ??= crypto.randomUUID();
    try {
      await api("POST", "/send", {
        leadId: view.lead?.id,
        conversationId: view.conversationId,
        channel,
        requestId: requestId.current,
        draft: template ? toDraft(choice) : { text, ...(channel === "EMAIL" ? { subject } : {}), ...(file ? { uploadId: file.id } : {}) },
        ...(later ? { dueAt: new Date(later).toISOString() } : {}),
      });
      if (later) notify("success", `Scheduled for ${longTime(new Date(later).toISOString())}`);
      requestId.current = undefined;
      setText("");
      setSubject("");
      setFile(undefined);
      setChoice(emptyChoice);
      setLater(undefined);
      setFormOpen(window.matchMedia("(min-width: 1024px)").matches);
      onSent();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  // Changing the message makes it a new message
  const edit = <A,>(fn: (a: A) => void) => (a: A) => {
    requestId.current = undefined;
    fn(a);
  };
  const submitOnShortcut = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send();
  };
  const canSchedule = channel === "EMAIL" || template;

  if (!formOpen && (template || channel === "EMAIL")) {
    return (
      <div className="flex shrink-0 flex-wrap gap-2 border-t border-border bg-card p-3">
        {usable.map((c) => (
          <Button key={c.channel} variant={c.channel === channel ? "default" : "outline"} className="h-11 flex-1" onClick={() => { switchChannel(c.channel); setFormOpen(true); }}>
            {c.channel === "EMAIL" ? "Write an email" : "Send a WhatsApp"}
          </Button>
        ))}
      </div>
    );
  }

  return (
    <form onSubmit={send} className="max-h-[60dvh] shrink-0 space-y-3 overflow-y-auto border-t border-border bg-card p-3 sm:p-4" aria-label="New message">
      <div className="flex flex-wrap items-center gap-2">
        {view.channels.length > 1 && usable.length > 1 && (
          <Choice<Channel> label="Send by" value={channel} onChange={edit(switchChannel)} options={usable.map((c) => ({ value: c.channel, label: channelLabel(c.channel) }))} />
        )}
        {channel === "WHATSAPP" && open && (
          <Choice
            label="Message type"
            value={wantTemplate ? "template" : "text"}
            onChange={edit((v: string) => setWantTemplate(v === "template"))}
            options={[
              { value: "text", label: "Write a message" },
              { value: "template", label: "Use a template" },
            ]}
          />
        )}
        <p className="text-sm text-muted-foreground">
          {channel === "WHATSAPP" && open
            ? `You can write freely until ${longTime(state!.windowEndsAt)}`
            : usable.length === 1
              ? `By ${channelLabel(channel)} to ${state?.address}`
              : `To ${state?.address}`}
        </p>
      </div>

      {missing && (
        <Notice tone="warning">
          {channelLabel(missing.channel)} is not available: {missing.unavailable ?? "this person asked not to be messaged"}. This will go by {channelLabel(channel)}.
        </Notice>
      )}

      {template ? (
        <>
          {!open && <p className="text-sm text-muted-foreground">WhatsApp needs an approved template until this person writes to you. After that you can write freely for 24 hours.</p>}
          <TemplateFields business={view.business} value={choice} onChange={edit(setChoice)} lead={lead} onBusy={setUploading} />
        </>
      ) : (
        <>
          {channel === "EMAIL" && (
            <Field label="Subject" htmlFor="msg-subject">
              <Input id="msg-subject" value={subject} maxLength={200} onChange={(e) => edit(setSubject)(e.target.value)} />
            </Field>
          )}
          <div>
            <label htmlFor="msg-text" className={channel === "EMAIL" ? "mb-1.5 block text-sm font-medium text-foreground" : "sr-only"}>
              Message
            </label>
            <Textarea
              id="msg-text"
              rows={channel === "EMAIL" ? 3 : 2}
              value={text}
              placeholder={channel === "EMAIL" ? undefined : file ? "Add a caption (optional)" : "Write a message"}
              onChange={(e) => edit(setText)(e.target.value)}
              onKeyDown={submitOnShortcut}
            />
          </div>
          {channel === "EMAIL" && /\{\{/.test(text + subject) && (
            <p className="text-sm text-muted-foreground">Will read: {fillText(`${subject} / ${text}`, lead).slice(0, 200)}</p>
          )}
        </>
      )}

      {later !== undefined && (
        <Field label="Send at" htmlFor="msg-later" className="max-w-xs">
          <Input id="msg-later" type="datetime-local" value={later} min={toLocalInput(new Date())} onChange={(e) => edit((v: string) => setLater(v))(e.target.value)} />
        </Field>
      )}
      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex flex-wrap items-center gap-2">
        {!template && <FilePicker key={channel} compact value={file} onChange={edit(setFile)} business={view.business} channel={channel} onBusy={setUploading} />}
        {canSchedule && (
          <Button type="button" variant={later === undefined ? "ghost" : "secondary"} className="h-11" onClick={() => edit(setLater)(later === undefined ? toLocalInput(new Date(Date.now() + 3_600_000)) : undefined)}>
            <CalendarBlank size={18} /> {later === undefined ? "Send later" : "Send now instead"}
          </Button>
        )}
        {view.messages.length > 0 && (template || channel === "EMAIL") && (
          <Button type="button" variant="ghost" className="h-11 lg:hidden" onClick={() => setFormOpen(false)}>
            Close
          </Button>
        )}
        <Button type="submit" className="ml-auto h-11" disabled={busy}>
          {busy ? <SpinnerGap size={18} className="animate-spin" /> : <PaperPlaneRight size={18} />}
          {later === undefined ? "Send" : "Schedule"}
        </Button>
      </div>
    </form>
  );
}

export const FIELD_HINT = `You can use ${LEAD_FIELDS.map((f) => `{{${f.key}}}`).join(", ")}.`;
