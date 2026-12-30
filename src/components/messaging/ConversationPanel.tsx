"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowsClockwise, DotsThree, FilePdf, ListChecks, Prohibit, SpinnerGap, X } from "@phosphor-icons/react";
import type { ThreadMessage, ThreadView } from "@/lib/messaging/types";
import { serviceName } from "@/lib/messaging/personalise";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Select } from "@/components/ui/form-field";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { api, errorText } from "./api";
import { Composer } from "./Composer";
import { brandLabel, ChannelIcon, longTime, Notice, shortTime, StatusMark, useLoad } from "./shared";

type Source = { conversationId: string; leadId?: undefined } | { leadId: string; conversationId?: undefined };

/** The whole conversation with one person, and the box to answer them. Used in the inbox and on every lead screen. */
export function ConversationPanel({
  source,
  startWith,
  onBack,
  onChanged,
  showLeadLink = true,
}: {
  source: Source;
  startWith?: "WHATSAPP" | "EMAIL";
  onBack?: () => void;
  onChanged?: () => void;
  showLeadLink?: boolean;
}) {
  const path = source.conversationId ? `/conversations/${source.conversationId}` : `/leads/${source.leadId}`;
  const load = React.useCallback((signal: AbortSignal) => api<ThreadView>("GET", path, undefined, signal), [path]);
  const { data: view, error, reload } = useLoad(load, 5000, path);
  const { notify } = useToast();
  const [confirmStop, setConfirmStop] = React.useState(false);
  const [followUpOpen, setFollowUpOpen] = React.useState(false);
  const scroller = React.useRef<HTMLDivElement>(null);
  const list = React.useRef<HTMLOListElement>(null);

  const changed = React.useCallback(() => {
    void reload();
    onChanged?.();
  }, [reload, onChanged]);

  const loaded = Boolean(view);
  // Stay at the newest message when one arrives, a photo loads or the form below grows,
  // unless the person has scrolled up to read something older
  React.useEffect(() => {
    const box = scroller.current;
    if (!box || !list.current) return;
    let atBottom = true;
    const toBottom = () => atBottom && box.scrollTo({ top: box.scrollHeight });
    const onScroll = () => {
      atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    };
    const watch = new ResizeObserver(toBottom);
    watch.observe(box);
    watch.observe(list.current);
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      watch.disconnect();
      box.removeEventListener("scroll", onScroll);
    };
  }, [loaded, path]);

  // Opening a conversation, or getting a message while it is open, marks it as read
  const lastInbound = view?.messages.findLast((m) => m.direction === "INBOUND")?.id;
  const conversationId = source.conversationId;
  React.useEffect(() => {
    if (!conversationId || !lastInbound || document.visibilityState !== "visible") return;
    api("PATCH", `/conversations/${conversationId}`, { action: "read" })
      .then(() => onChanged?.())
      .catch(() => undefined);
  }, [conversationId, lastInbound, onChanged]);

  const act = async (run: () => Promise<unknown>, done: string) => {
    try {
      await run();
      notify("success", done);
    } catch (err) {
      notify("error", errorText(err));
    }
    changed();
  };

  if (!view) {
    return (
      <div className="flex h-full flex-col p-4">
        {error ? (
          <Notice tone="error" action={<Button size="sm" variant="outline" onClick={() => void reload()}>Try again</Button>}>{error}</Notice>
        ) : (
          <div className="space-y-4" aria-label="Loading conversation">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-14 w-2/3" />
            <Skeleton className="ml-auto h-14 w-1/2" />
          </div>
        )}
      </div>
    );
  }

  const stopped = view.channels.filter((c) => c.optedOut);
  const canStop = Boolean(conversationId) && view.channels.some((c) => c.address && !c.optedOut);
  const messages = [...view.messages].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-border p-3 sm:px-4">
        {onBack && (
          <Button variant="ghost" size="icon" className="size-11 lg:hidden" onClick={onBack} aria-label="Back to conversations">
            <ArrowLeft size={20} />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-foreground">{view.name}</h2>
          <p className="truncate text-sm text-muted-foreground">
            {[brandLabel(view.business), serviceName(view.lead?.service ?? ""), view.channels.map((c) => c.address).filter(Boolean)[0]].filter(Boolean).join(" · ")}
          </p>
        </div>
        {showLeadLink && view.lead && (
          <Button asChild variant="outline" size="sm" className="h-11 sm:h-9">
            <Link href={`/pipeline/${view.lead.id}`}>Open lead</Link>
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-11" aria-label="More actions">
              <DotsThree size={22} weight="bold" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {view.lead && (
              <DropdownMenuItem onSelect={() => setFollowUpOpen(true)}>
                <ListChecks size={18} /> Start a follow-up plan
              </DropdownMenuItem>
            )}
            {canStop && (
              <DropdownMenuItem onSelect={() => setConfirmStop(true)}>
                <Prohibit size={18} /> Stop messaging this person
              </DropdownMenuItem>
            )}
            {!view.lead && !canStop && <DropdownMenuItem disabled>Nothing to do here</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {(view.followUps.length > 0 || stopped.length > 0) && (
        <div className="space-y-2 border-b border-border p-3 sm:px-4">
          {view.followUps.map((f) => (
            <Notice
              key={f.id}
              action={
                <Button size="sm" variant="outline" onClick={() => act(() => api("DELETE", `/follow-ups/${f.id}`), "Follow-up stopped")}>
                  Stop plan
                </Button>
              }
            >
              In the plan <span className="font-medium">{f.planName}</span>. Next message {longTime(f.next)}. {f.channel === "EMAIL" ? "Email replies go to your mailbox, so stop the plan here if they answer." : "It stops by itself when they reply."}
            </Notice>
          ))}
          {stopped.map((c) => (
            <Notice
              key={c.channel}
              tone="warning"
              action={
                conversationId && (
                  <Button size="sm" variant="outline" onClick={() => act(() => api("PATCH", `/conversations/${conversationId}`, { action: "opt-in", channel: c.channel }), "You can message this person again")}>
                    Allow messages
                  </Button>
                )
              }
            >
              {c.channel === "WHATSAPP"
                ? "This person asked not to be messaged on WhatsApp."
                : "This person asked not to get bulk or follow-up emails. You can still answer them one to one."}{" "}
              Allow messages only if they have asked to hear from you again.
            </Notice>
          ))}
        </div>
      )}

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto bg-background p-3 sm:p-4" role="log" aria-label={`Messages with ${view.name}`} tabIndex={0}>
        {messages.length === 0 && (
          <div className="grid h-full min-h-32 place-items-center text-center text-sm text-muted-foreground">
            <p>
              No messages with {view.name} yet.
              <br />
              Send the first one below.
            </p>
          </div>
        )}
        <ol ref={list} className="space-y-3">
          {messages.map((m) => (
            <Bubble
              key={m.id}
              message={m}
              onCancel={() => act(() => api("PATCH", `/messages/${m.id}`, { action: "cancel" }), "Message cancelled")}
              onRetry={() => act(() => api("PATCH", `/messages/${m.id}`, { action: "retry" }), "Sending again")}
            />
          ))}
        </ol>
      </div>

      <Composer key={path} view={view} onSent={changed} startWith={startWith} />

      {confirmStop && (
        <ConfirmDialog
          title={`Stop messaging ${view.name}?`}
          message="They will be left out of bulk messages and follow-ups on WhatsApp and email, for all four brands. You can allow messages again later."
          confirmLabel="Stop messages"
          onClose={() => setConfirmStop(false)}
          onConfirm={() => {
            setConfirmStop(false);
            void act(() => api("PATCH", `/conversations/${conversationId}`, { action: "opt-out" }), "This person will not be messaged");
          }}
        />
      )}
      {view.lead && followUpOpen && (
        <StartFollowUpDialog leadIds={[view.lead.id]} business={view.business} title={`Follow up with ${view.name}`} onClose={() => setFollowUpOpen(false)} onStarted={changed} />
      )}
    </div>
  );
}

function Bubble({ message: m, onCancel, onRetry }: { message: ThreadMessage; onCancel: () => void; onRetry: () => void }) {
  const mine = m.direction === "OUTBOUND";
  const [allText, setAllText] = React.useState(false);
  const long = m.content.length > 900;
  return (
    <li className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] space-y-2 rounded-lg border px-3 py-2 text-sm sm:max-w-[70%] ${m.scheduled ? "border-dashed border-input bg-card" : mine ? "border-success/25 bg-success-soft" : "border-border bg-card"}`}>
        {m.attachment && <Attachment message={m} />}
        {m.subject && <p className="font-semibold text-foreground">{m.subject}</p>}
        {m.content && <p className="whitespace-pre-wrap break-words text-foreground">{long && !allText ? `${m.content.slice(0, 900)}...` : m.content}</p>}
        {long && (
          <button type="button" className="cursor-pointer font-medium text-foreground underline underline-offset-4" onClick={() => setAllText(!allText)}>
            {allText ? "Show less" : "Show all"}
          </button>
        )}
        {m.errorReason && (m.status === "FAILED" || m.status === "UNCONFIRMED") && <p className="text-destructive">{m.errorReason}.</p>}
        {m.retryProblem && <p className="text-muted-foreground">{m.retryProblem}.</p>}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <ChannelIcon channel={m.channel} size={14} />
          <time dateTime={m.at} title={new Date(m.at).toLocaleString()}>
            {m.scheduled ? `Goes out ${longTime(m.at)}` : shortTime(m.at)}
          </time>
          {mine && <StatusMark status={m.status} scheduled={m.scheduled} />}
          {mine && m.sender && <span>{m.sender}</span>}
          {m.origin && <Badge variant="secondary">{m.origin === "bulk" ? "Bulk message" : "Follow-up"}</Badge>}
          {m.status === "FAILED" && mine && !m.retryProblem && (
            <button type="button" onClick={onRetry} className="inline-flex min-h-8 cursor-pointer items-center gap-1 font-medium text-foreground underline underline-offset-4">
              <ArrowsClockwise size={14} /> Send again
            </button>
          )}
          {m.scheduled && (
            <button type="button" onClick={onCancel} className="inline-flex min-h-8 cursor-pointer items-center gap-1 font-medium text-foreground underline underline-offset-4">
              <X size={14} /> Cancel message
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function Attachment({ message: m }: { message: ThreadMessage }) {
  const a = m.attachment!;
  const [gone, setGone] = React.useState(false);
  const url = a.viewable ? `/api/v1/messaging/media/${m.id}` : a.link;
  const label = a.fileName || { image: "Photo", video: "Video", audio: "Voice message", document: "Document" }[a.type];
  if (!url || gone) {
    return (
      <p className="rounded-md bg-muted px-3 py-2 text-muted-foreground">
        {label}
        {gone && " (WhatsApp no longer has this file)"}
      </p>
    );
  }
  if (a.type === "image") {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="block">
        {/* eslint-disable-next-line @next/next/no-img-element -- private file behind a login, so it cannot go through the image optimiser */}
        <img src={url} alt={m.content || label} loading="lazy" onError={() => setGone(true)} className="max-h-72 w-auto max-w-full rounded-md" />
      </a>
    );
  }
  if (a.type === "video") return <video src={url} controls preload="metadata" onError={() => setGone(true)} className="max-h-72 max-w-full rounded-md" />;
  if (a.type === "audio") return <audio src={url} controls preload="none" onError={() => setGone(true)} className="max-w-full" />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2 rounded-md border border-border bg-card px-3 py-2 font-medium text-foreground hover:bg-muted">
      <FilePdf size={20} className="shrink-0 text-muted-foreground" />
      <span className="truncate">{label}</span>
    </a>
  );
}

interface PlanRow {
  _id: string;
  name: string;
  business: string;
  channel: string;
  isActive: boolean;
  steps: unknown[];
}

export function StartFollowUpDialog({ leadIds, business, title, onClose, onStarted }: { leadIds: string[]; /** Leave out when the leads may belong to different brands */ business?: string; title: string; onClose: () => void; onStarted: () => void }) {
  const { notify } = useToast();
  const load = React.useCallback((signal: AbortSignal) => api<{ plans: PlanRow[] }>("GET", "/plans", undefined, signal), []);
  const { data, error, loading } = useLoad(load);
  const plans = (data?.plans ?? []).filter((p) => (!business || p.business === business) && p.isActive);
  const [planId, setPlanId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string>();

  const start = async () => {
    if (!planId) return setProblem("Choose a plan");
    setBusy(true);
    setProblem(undefined);
    try {
      const r = await api<{ started: number; already: number; problems: { name: string; reason: string }[] }>("POST", "/follow-ups", { planId, leadIds });
      const parts = [`Follow-up started for ${r.started} ${r.started === 1 ? "person" : "people"}`];
      if (r.already) parts.push(`${r.already} already in this plan`);
      if (r.problems.length) parts.push(`${r.problems.length} left out: ${r.problems[0].name}, ${r.problems[0].reason.toLowerCase()}`);
      notify(r.started ? "success" : "info", parts.join(". "));
      onStarted();
      onClose();
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="space-y-4">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>The messages go out by themselves and stop when the person replies on WhatsApp. Email replies go to your mailbox, so stop the plan yourself if they answer there.</DialogDescription>
        </DialogHeader>
        {loading ? (
          <Skeleton className="h-10 w-full" />
        ) : plans.length ? (
          <Field label="Plan" htmlFor="followup-plan">
            <Select id="followup-plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">Choose a plan</option>
              {plans.map((p) => (
                <option key={p._id} value={p._id}>
                  {!business && `${brandLabel(p.business)}: `}
                  {p.name} ({p.steps.length} {p.steps.length === 1 ? "message" : "messages"}, {p.channel === "EMAIL" ? "email" : "WhatsApp"})
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Notice action={<Link href="/messages/follow-ups" className="font-medium underline underline-offset-4">Open follow-ups</Link>}>There is no active plan{business && ` for ${brandLabel(business)}`} yet.</Notice>
        )}
        {(problem || error) && <Notice tone="error">{problem || error}</Notice>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={start} disabled={busy || !plans.length}>
            {busy && <SpinnerGap size={18} className="animate-spin" />} Start follow-up
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
