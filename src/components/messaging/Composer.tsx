"use client";

import * as React from "react";
import { isPast } from "date-fns";
import { CalendarBlank, PaperPlaneRight, SpinnerGap } from "@phosphor-icons/react";
import type { ThreadMessage, ThreadView } from "@/lib/messaging/types";
import { fillText, LEAD_FIELDS } from "@/lib/messaging/personalise";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { api, errorText, sentFiles, type UploadedFile } from "./api";
import { FilePicker } from "./FilePicker";
import { emptyChoice, TemplateFields, templateReady, templateText, toDraft, type TemplateChoice } from "./TemplateFields";
import { longTime, Notice, toLocalInput } from "./shared";

/** What the chat shows while a message is on its way. */
export interface Outgoing {
  key: string;
  message: ThreadMessage;
  /** Set once the CRM has accepted it */
  id?: string;
}

const wide = () => window.matchMedia("(min-width: 1024px)").matches;

/** Writes and sends one message. Only offers what WhatsApp or email will really accept right now. */
export function Composer({ view, onOutgoing, onSent }: { view: ThreadView; onOutgoing: (o: Outgoing, failed?: boolean) => void; onSent: () => void }) {
  const { notify } = useToast();
  const { channel } = view;
  const state = view.channels[0];
  const email = channel === "EMAIL";
  const open = Boolean(state?.windowEndsAt);
  const blocked = state?.unavailable ?? (!email && state?.optedOut ? "This person asked not to be messaged" : undefined);

  const [wantTemplate, setWantTemplate] = React.useState(false);
  const [text, setText] = React.useState("");
  const [subject, setSubject] = React.useState("");
  const [file, setFile] = React.useState<UploadedFile>();
  const [choice, setChoice] = React.useState<TemplateChoice>(emptyChoice);
  const [later, setLater] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  // The email and template forms take a lot of room, so once there is a history they open when asked for
  const [formOpen, setFormOpen] = React.useState(!view.messages.length);
  const [error, setError] = React.useState<string>();
  // The same id is used until this message is accepted, so pressing Send again after a lost connection is safe
  const requestId = React.useRef<string>(undefined);
  const onScreen = React.useRef(true);
  React.useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);

  const template = !email && (!open || wantTemplate);
  const lead = { fullName: view.name, business: view.business, interestedServices: view.lead?.service ? [view.lead.service] : [] };

  if (blocked) {
    return (
      <div className="border-t border-border bg-card p-4 text-sm">
        <p className="font-medium text-foreground">You can&apos;t send {email ? "an email" : "a WhatsApp message"} right now</p>
        <p className="mt-0.5 text-muted-foreground">{blocked}.</p>
      </div>
    );
  }

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setError(undefined);
    if (uploading) return setError("Wait for the file to finish uploading");
    if (template && !templateReady(choice)) return setError(choice.template ? "Fill in the blanks and attach the file this template needs" : "Choose a template");
    if (email && !subject.trim()) return setError("Add a subject");
    if (!template && !text.trim() && !(file && !email)) return setError("Write a message first");
    if (later !== undefined && (!later || isPast(new Date(later)))) return setError("Pick a time in the future");

    const key = (requestId.current ??= crypto.randomUUID());
    const draft = template ? toDraft(choice) : { text, ...(email ? { subject } : {}), ...(file ? { uploadId: file.id } : {}) };
    const dueAt = later ? new Date(later).toISOString() : undefined;
    const written = { text, subject, file, choice, later, formOpen };
    const outgoing: Outgoing = {
      key,
      message: {
        id: key,
        channel,
        direction: "OUTBOUND",
        content: template ? templateText(choice, lead) : email ? fillText(text, lead) : text,
        subject: email ? fillText(subject, lead) : undefined,
        status: "QUEUED",
        sender: "",
        at: new Date().toISOString(),
        scheduled: false,
        attachment: !template && file ? { type: file.type, fileName: file.fileName, link: file.preview, viewable: false } : undefined,
      },
    };

    // Show it straight away. If the CRM refuses it, everything written comes back
    setBusy(true);
    if (!dueAt) onOutgoing(outgoing);
    setText("");
    setSubject("");
    setFile(undefined);
    setChoice(emptyChoice);
    setLater(undefined);
    if (template || email) setFormOpen(false);
    try {
      const sent = await api<{ id: string }>("POST", "/send", { leadId: view.lead?.id, conversationId: view.conversationId, channel, requestId: key, draft, ...(dueAt ? { dueAt } : {}) });
      requestId.current = undefined;
      if (written.file?.preview) sentFiles.set(sent.id, written.file.preview);
      if (dueAt) notify("success", `Scheduled for ${longTime(dueAt)}`);
      else onOutgoing({ ...outgoing, id: sent.id });
      onSent();
    } catch (err) {
      onOutgoing(outgoing, true);
      setText(written.text);
      setSubject(written.subject);
      setFile(written.file);
      setChoice(written.choice);
      setLater(written.later);
      setFormOpen(written.formOpen);
      setError(errorText(err));
      // They have moved on to another screen, where the message above cannot be seen
      if (!onScreen.current) notify("error", `Your message to ${view.name} was not sent. ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  };

  // Changing the message makes it a new message
  const edit = <A,>(fn: (a: A) => void) => (a: A) => {
    requestId.current = undefined;
    fn(a);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    // As in WhatsApp: Enter sends, Shift and Enter starts a new line. An email needs Ctrl, because it has paragraphs
    if (e.ctrlKey || e.metaKey || (!email && !e.shiftKey && wide())) {
      e.preventDefault();
      void send();
    }
  };

  if ((template || email) && !formOpen) {
    return (
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-card p-3">
        <Button className="h-11 w-full sm:w-auto" onClick={() => setFormOpen(true)}>
          {email ? "Write an email" : "Send a template"}
        </Button>
        {!email && open && (
          <Button variant="ghost" className="h-11" onClick={() => setWantTemplate(false)}>Write a message instead</Button>
        )}
        {!email && !open && <p className="min-w-0 flex-1 text-sm text-muted-foreground">You can write freely for 24 hours after they write to you.</p>}
      </div>
    );
  }

  const attach = !template && <FilePicker key={channel} compact value={file} onChange={edit(setFile)} business={view.business} channel={channel} onBusy={setUploading} />;

  // WhatsApp, inside the 24 hours: one row, like the app
  if (!email && !template) {
    return (
      <form onSubmit={send} className="shrink-0 space-y-2 border-t border-border bg-card p-3" aria-label="New message">
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-wrap items-end gap-2">
          {attach}
          <label htmlFor="msg-text" className="sr-only">Message</label>
          <Textarea
            id="msg-text"
            rows={1}
            value={text}
            readOnly={busy}
            placeholder={file ? "Add a caption (optional)" : "Write a message"}
            onChange={(e) => edit(setText)(e.target.value)}
            onKeyDown={onKeyDown}
            className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none py-2.5"
          />
          <Button type="submit" className="h-11" disabled={busy} aria-label="Send">
            {busy ? <SpinnerGap size={18} className="animate-spin" /> : <PaperPlaneRight size={18} />}
            <span className="hidden sm:inline">Send</span>
          </Button>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
          You can write freely until {longTime(state!.windowEndsAt)}.
          <button type="button" className="min-h-8 cursor-pointer font-medium text-foreground underline underline-offset-4" onClick={() => { setWantTemplate(true); setFormOpen(true); }}>
            Use a template
          </button>
        </p>
      </form>
    );
  }

  return (
    <form onSubmit={send} className="max-h-[65%] shrink-0 space-y-3 overflow-y-auto border-t border-border bg-card p-3 sm:p-4" aria-label={email ? "New email" : "New template message"}>
      {template ? (
        <TemplateFields business={view.business} value={choice} onChange={edit(setChoice)} lead={lead} onBusy={setUploading} />
      ) : (
        <>
          <Field label="Subject" htmlFor="msg-subject">
            <Input id="msg-subject" value={subject} maxLength={200} onChange={(e) => edit(setSubject)(e.target.value)} />
          </Field>
          <Field label="Message" htmlFor="msg-text">
            <Textarea id="msg-text" rows={5} value={text} readOnly={busy} onChange={(e) => edit(setText)(e.target.value)} onKeyDown={onKeyDown} />
          </Field>
          {/\{\{/.test(text + subject) && <p className="text-sm text-muted-foreground">Will read: {fillText(`${subject} / ${text}`, lead).slice(0, 200)}</p>}
        </>
      )}
      {later !== undefined && (
        <Field label="Send at" htmlFor="msg-later" className="max-w-xs">
          <Input id="msg-later" type="datetime-local" value={later} min={toLocalInput(new Date())} onChange={(e) => edit((v: string) => setLater(v))(e.target.value)} />
        </Field>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        {attach}
        <Button type="button" variant={later === undefined ? "ghost" : "secondary"} className="h-11" onClick={() => edit(setLater)(later === undefined ? toLocalInput(new Date(Date.now() + 3_600_000)) : undefined)}>
          <CalendarBlank size={18} /> {later === undefined ? "Send later" : "Send now instead"}
        </Button>
        <div className="ml-auto flex gap-2">
          {(view.messages.length > 0 || (!email && open)) && (
            <Button type="button" variant="ghost" className="h-11" onClick={() => { setFormOpen(false); setWantTemplate(false); setError(undefined); }}>Close</Button>
          )}
          <Button type="submit" className="h-11" disabled={busy}>
            {busy ? <SpinnerGap size={18} className="animate-spin" /> : <PaperPlaneRight size={18} />}
            {later === undefined ? "Send" : "Schedule"}
          </Button>
        </div>
      </div>
    </form>
  );
}

export const FIELD_HINT = `You can use ${LEAD_FIELDS.map((f) => `{{${f.key}}}`).join(", ")}.`;
