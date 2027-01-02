"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowsClockwise, Copy, DotsThree, FilePdf, FilmStrip, IdentificationCard, ListChecks, Broom, Prohibit, SpinnerGap, Trash, X } from "@phosphor-icons/react";
import type { ThreadMessage, ThreadView } from "@/lib/messaging/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Select } from "@/components/ui/form-field";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { api, errorText, sentFiles } from "./api";
import { Composer, type Outgoing } from "./Composer";
import { brandLabel, clock, dayName, longTime, Notice, StatusMark, useLoad } from "./shared";

type Channel = "WHATSAPP" | "EMAIL";
type Source = { conversationId: string; leadId?: undefined; channel?: undefined } | { leadId: string; channel: Channel; conversationId?: undefined };

/** Ask often only while something is on its way out. */
const onItsWay = (m: ThreadMessage) => m.direction === "OUTBOUND" && !m.scheduled && (m.status === "QUEUED" || m.status === "SENDING");
const howOften = (view?: ThreadView) => (view?.messages.some(onItsWay) ? 1200 : 4000);

/** One chat with one person: WhatsApp or email, never both. Used in the inboxes and inside the lead screen. */
export function ConversationPanel({
  source,
  embedded,
  onBack,
  onChanged,
  onDeleted,
}: {
  source: Source;
  /** Inside the lead screen, which already shows who this is */
  embedded?: boolean;
  onBack?: () => void;
  onChanged?: () => void;
  /** Called at once. The promise says whether the server agreed */
  onDeleted?: (work: Promise<boolean>) => void;
}) {
  const path = source.conversationId ? `/conversations/${source.conversationId}` : `/leads/${source.leadId}?channel=${source.channel}`;
  const load = React.useCallback((signal: AbortSignal) => api<ThreadView>("GET", path, undefined, signal), [path]);
  const { data: view, error, reload } = useLoad(load, howOften, path);
  const { notify } = useToast();
  const [asking, setAsking] = React.useState<"stop" | "clear" | "delete" | { message: string }>();
  const [followUpOpen, setFollowUpOpen] = React.useState(false);
  const [outgoing, setOutgoing] = React.useState<Outgoing[]>([]);
  /** Messages being cleared or deleted. They leave the screen at once and come back if it fails */
  const [gone, setGone] = React.useState<string[]>([]);
  const scroller = React.useRef<HTMLDivElement>(null);
  const list = React.useRef<HTMLDivElement>(null);
  const pinned = React.useRef(true);
  const [awayFromEnd, setAwayFromEnd] = React.useState(false);

  const changed = React.useCallback(() => {
    void reload();
    onChanged?.();
  }, [reload, onChanged]);

  const toEnd = () => {
    pinned.current = true;
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  };

  const loaded = Boolean(view);
  // Stay at the newest message when one arrives or a photo loads, unless the person has scrolled up to read
  React.useEffect(() => {
    const box = scroller.current;
    if (!box || !list.current) return;
    const follow = () => pinned.current && box.scrollTo({ top: box.scrollHeight });
    const onScroll = () => {
      pinned.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
      setAwayFromEnd(!pinned.current);
    };
    const watch = new ResizeObserver(follow);
    watch.observe(box);
    watch.observe(list.current);
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      watch.disconnect();
      box.removeEventListener("scroll", onScroll);
    };
  }, [loaded, path]);

  // Opening a chat, or getting a message while it is open, marks it as read
  const lastInbound = view?.messages.findLast((m) => m.direction === "INBOUND")?.id;
  const conversationId = view?.conversationId;
  React.useEffect(() => {
    if (!conversationId || !lastInbound || document.visibilityState !== "visible") return;
    api("PATCH", `/conversations/${conversationId}`, { action: "read" })
      .then(() => onChanged?.())
      .catch(() => undefined);
  }, [conversationId, lastInbound, onChanged]);

  const act = async (run: () => Promise<unknown>, done: string) => {
    let ok = true;
    try {
      await run();
      notify("success", done);
    } catch (err) {
      ok = false;
      notify("error", errorText(err));
    }
    changed();
    return ok;
  };
  const removeNow = (ids: string[], run: () => Promise<unknown>, done: string) => {
    setGone((g) => [...g, ...ids]);
    const work = act(run, done);
    void work.then((ok) => !ok && setGone((g) => g.filter((id) => !ids.includes(id))));
    return work;
  };
  const patch = (body: object) => api("PATCH", `/conversations/${conversationId}`, body);

  const onOutgoing = React.useCallback((o: Outgoing, failed?: boolean) => {
    pinned.current = true;
    setOutgoing((all) => [...all.filter((x) => x.key !== o.key), ...(failed ? [] : [o])]);
  }, []);

  if (!view) {
    return (
      <div className="flex h-full flex-col p-4">
        {error ? (
          <Notice tone="error" action={<Button size="sm" variant="outline" onClick={() => void reload()}>Try again</Button>}>{error}</Notice>
        ) : (
          <div className="space-y-4" aria-label="Loading chat">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-14 w-2/3" />
            <Skeleton className="ml-auto h-14 w-1/2" />
          </div>
        )}
      </div>
    );
  }

  const email = view.channel === "EMAIL";
  const person = view.channels[0];
  const canStop = Boolean(conversationId && person?.address && !person.optedOut);
  const known = new Set(view.messages.map((m) => m.id));
  const messages = [...view.messages.filter((m) => !gone.includes(m.id)), ...outgoing.filter((o) => !o.id || !known.has(o.id)).map((o) => o.message)].sort((a, b) => Number(a.scheduled) - Number(b.scheduled) || a.at.localeCompare(b.at));
  const chat = email ? "email history" : "chat";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-border px-3 py-2 sm:px-4">
        {onBack && (
          <Button variant="ghost" size="icon" className="size-11 lg:hidden" onClick={onBack} aria-label="Back to the list">
            <ArrowLeft size={20} />
          </Button>
        )}
        <div className="min-w-0 flex-1 py-1">
          {!embedded && <h2 className="truncate text-base font-semibold text-foreground">{view.name}</h2>}
          <p className="break-words text-sm text-muted-foreground">{[person?.address, !embedded && brandLabel(view.business)].filter(Boolean).join(" · ") || "No contact details"}</p>
        </div>
        {!embedded && view.lead && (
          <Button asChild variant="outline" className="hidden sm:inline-flex">
            <Link href={`/pipeline/${view.lead.id}`}>Open lead</Link>
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-11" aria-label="Chat options">
              <DotsThree size={22} weight="bold" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!embedded && view.lead && (
              <DropdownMenuItem asChild className="sm:hidden">
                <Link href={`/pipeline/${view.lead.id}`}><IdentificationCard size={18} /> Open lead</Link>
              </DropdownMenuItem>
            )}
            {view.lead && (
              <DropdownMenuItem onSelect={() => setFollowUpOpen(true)}>
                <ListChecks size={18} /> Start a follow-up plan
              </DropdownMenuItem>
            )}
            {canStop && (
              <DropdownMenuItem onSelect={() => setAsking("stop")}>
                <Prohibit size={18} /> Stop messaging this person
              </DropdownMenuItem>
            )}
            {view.canRemove && conversationId && (
              <>
                {(view.lead || canStop) && <DropdownMenuSeparator />}
                <DropdownMenuItem disabled={!view.messages.length} onSelect={() => setAsking("clear")}>
                  <Broom size={18} /> Clear {chat}
                </DropdownMenuItem>
                <DropdownMenuItem destructive onSelect={() => setAsking("delete")}>
                  <Trash size={18} /> Delete {chat}
                </DropdownMenuItem>
              </>
            )}
            {!view.lead && !canStop && !(view.canRemove && conversationId) && <DropdownMenuItem disabled>Nothing to do here yet</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {(view.followUps.length > 0 || person?.optedOut) && (
        <div className="space-y-2 border-b border-border p-3 sm:px-4">
          {view.followUps.map((f) => (
            <Notice
              key={f.id}
              action={<Button size="sm" variant="outline" onClick={() => act(() => api("DELETE", `/follow-ups/${f.id}`), "Follow-up stopped")}>Stop plan</Button>}
            >
              In the plan <span className="font-medium">{f.planName}</span>. Next message {longTime(f.next)}.{email && " Stop it here if they answer by email."}
            </Notice>
          ))}
          {person?.optedOut && (
            <Notice
              tone="warning"
              action={conversationId && <Button size="sm" variant="outline" onClick={() => act(() => patch({ action: "opt-in", channel: view.channel }), "You can message this person again")}>Allow messages</Button>}
            >
              {email ? "This person asked not to get bulk or follow-up emails. You can still answer them one to one." : "This person asked not to be messaged on WhatsApp."} Allow messages only if they have asked to hear from you again.
            </Notice>
          )}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        <div ref={scroller} className="h-full overflow-y-auto bg-background p-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40 sm:p-4" role="log" aria-label={`Messages with ${view.name}`} tabIndex={0}>
          <div ref={list}>
            {messages.length === 0 && (
              <p className="py-12 text-center text-sm text-muted-foreground">{email ? "No emails sent yet." : "No WhatsApp messages yet."}</p>
            )}
            <ol className="space-y-2">
              {messages.map((m, i) => {
                const day = m.scheduled ? "Scheduled" : dayName(m.at);
                const before = messages[i - 1];
                const newDay = !before || day !== (before.scheduled ? "Scheduled" : dayName(before.at));
                return (
                  <React.Fragment key={m.id}>
                    {newDay && <li className="py-2 text-center text-xs font-medium text-muted-foreground">{day}</li>}
                    <Bubble
                      message={m}
                      canRemove={Boolean(view.canRemove) && known.has(m.id) && !onItsWay(m) && !m.scheduled}
                      onCancel={() => act(() => api("PATCH", `/messages/${m.id}`, { action: "cancel" }), "Message cancelled")}
                      onRetry={() => act(() => api("PATCH", `/messages/${m.id}`, { action: "retry" }), "Sending again")}
                      onRemove={() => setAsking({ message: m.id })}
                    />
                  </React.Fragment>
                );
              })}
            </ol>
          </div>
        </div>
        {awayFromEnd && (
          <Button variant="outline" size="icon" className="absolute bottom-3 right-4 size-11 rounded-full" onClick={toEnd} aria-label="Go to the newest message">
            <ArrowDown size={18} />
          </Button>
        )}
      </div>

      {email && view.repliesTo && (
        <p className="border-t border-border bg-card px-4 py-2.5 text-sm text-muted-foreground">Replies arrive in the {view.repliesTo} mailbox, not here.</p>
      )}
      <Composer key={path} view={view} onOutgoing={onOutgoing} onSent={changed} />

      {asking === "stop" && (
        <ConfirmDialog
          title={`Stop messaging ${view.name}?`}
          message="They will be left out of bulk messages and follow-ups on WhatsApp and email, for all four brands. You can allow messages again later."
          confirmLabel="Stop messages"
          onClose={() => setAsking(undefined)}
          onConfirm={() => {
            setAsking(undefined);
            void act(() => patch({ action: "opt-out" }), "This person will not be messaged");
          }}
        />
      )}
      {(asking === "clear" || asking === "delete") && (
        <ConfirmDialog
          title={asking === "clear" ? `Clear the ${chat} with ${view.name}?` : `Delete the ${chat} with ${view.name}?`}
          message={
            asking === "clear"
              ? "The messages disappear from the CRM for the whole team, and you cannot bring them back. Scheduled messages and follow-up plans carry on. Nothing changes for the customer."
              : "The messages disappear from the CRM for the whole team, and you cannot bring them back. Scheduled messages and follow-up plans on this channel are cancelled. The lead stays, and a new message starts the chat again. Nothing changes for the customer."
          }
          confirmLabel={asking === "clear" ? `Clear ${chat}` : `Delete ${chat}`}
          onClose={() => setAsking(undefined)}
          onConfirm={() => {
            const action = asking;
            setAsking(undefined);
            setOutgoing([]);
            // Clearing keeps what is still waiting to go out
            const ids = view.messages.filter((m) => action === "delete" || !(m.scheduled || ["QUEUED", "PAUSED", "SENDING"].includes(m.status))).map((m) => m.id);
            const work = removeNow(ids, () => patch({ action }), action === "clear" ? "Cleared" : "Deleted");
            if (action === "delete") onDeleted?.(work);
          }}
        />
      )}
      {typeof asking === "object" && (
        <ConfirmDialog
          title="Delete this message?"
          message="It disappears from the CRM for the whole team, and you cannot bring it back. The customer still has it."
          confirmLabel="Delete message"
          onClose={() => setAsking(undefined)}
          onConfirm={() => {
            const id = asking.message;
            setAsking(undefined);
            setOutgoing((all) => all.filter((o) => o.id !== id));
            void removeNow([id], () => api("PATCH", `/messages/${id}`, { action: "remove" }), "Message deleted");
          }}
        />
      )}
      {view.lead && followUpOpen && (
        <StartFollowUpDialog leadIds={[view.lead.id]} business={view.business} title={`Follow up with ${view.name}`} onClose={() => setFollowUpOpen(false)} onStarted={changed} />
      )}
    </div>
  );
}

function Bubble({ message: m, canRemove, onCancel, onRetry, onRemove }: { message: ThreadMessage; canRemove: boolean; onCancel: () => void; onRetry: () => void; onRemove: () => void }) {
  const mine = m.direction === "OUTBOUND";
  const { notify } = useToast();
  const [allText, setAllText] = React.useState(false);
  const long = m.content.length > 900;
  const look = m.scheduled ? "border-dashed border-input bg-card" : mine ? "border-success/25 bg-success-soft" : "border-border bg-card";
  const small = "inline-flex min-h-8 cursor-pointer items-center gap-1 font-medium text-foreground underline underline-offset-4";
  return (
    <li className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className={`min-w-0 max-w-[88%] space-y-1.5 rounded-lg border px-3 py-2 text-sm sm:max-w-[75%] ${look}`}>
        {m.attachment && <Attachment message={m} />}
        {m.subject && <p className="break-words font-semibold text-foreground">{m.subject}</p>}
        {m.content && <p className="whitespace-pre-wrap break-words text-foreground">{long && !allText ? `${m.content.slice(0, 900)}...` : m.content}</p>}
        {long && <button type="button" className={small} onClick={() => setAllText(!allText)}>{allText ? "Show less" : "Show all"}</button>}
        {m.errorReason && (m.status === "FAILED" || m.status === "UNCONFIRMED") && <p className="text-destructive">{m.errorReason}.</p>}
        {m.retryProblem && <p className="text-muted-foreground">{m.retryProblem}.</p>}
        <div className="flex flex-wrap items-center gap-x-2.5 text-xs text-muted-foreground">
          {mine && m.sender && <span>{m.sender}</span>}
          <time dateTime={m.at} title={new Date(m.at).toLocaleString()}>{m.scheduled ? `Goes out ${longTime(m.at)}` : clock(m.at)}</time>
          {mine && <StatusMark status={m.status} scheduled={m.scheduled} />}
          {m.origin && <Badge variant="secondary">{m.origin === "bulk" ? "Bulk message" : "Follow-up"}</Badge>}
          {m.status === "FAILED" && mine && !m.retryProblem && <button type="button" onClick={onRetry} className={small}><ArrowsClockwise size={14} /> Send again</button>}
          {m.scheduled && <button type="button" onClick={onCancel} className={small}><X size={14} /> Cancel message</button>}
          {(m.content || canRemove) && (
            <DropdownMenu>
              <DropdownMenuTrigger aria-label="Message options" className="-my-1 -mr-2 ml-auto grid size-9 cursor-pointer place-items-center rounded-md outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40">
                <DotsThree size={18} weight="bold" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={2}>
                {m.content && (
                  <DropdownMenuItem onSelect={() => navigator.clipboard.writeText(m.content).then(() => notify("success", "Text copied"), () => notify("error", "Your browser did not allow copying"))}>
                    <Copy size={18} /> Copy text
                  </DropdownMenuItem>
                )}
                {canRemove && <DropdownMenuItem destructive onSelect={onRemove}><Trash size={18} /> Delete message</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </li>
  );
}

function Attachment({ message: m }: { message: ThreadMessage }) {
  const a = m.attachment!;
  const [state, setState] = React.useState<"loading" | "shown" | "gone">("loading");
  // Remembered when the bubble is first drawn, so the picture does not reload when the CRM confirms it
  const [url] = React.useState(() => sentFiles.get(m.id) ?? (a.viewable ? `/api/v1/messaging/media/${m.id}` : a.link));
  const label = a.fileName || { image: "Photo", video: "Video", audio: "Voice message", document: "Document" }[a.type];
  if (!url || state === "gone") {
    return (
      <p className="break-words rounded-md bg-muted px-3 py-2 text-muted-foreground">
        {label}
        {state === "gone" && " (WhatsApp no longer has this file)"}
      </p>
    );
  }
  const gone = () => setState("gone");
  if (a.type === "image") {
    return (
      <a href={url} target="_blank" rel="noreferrer" className={`block overflow-hidden rounded-md ${state === "loading" ? "h-48 w-64 max-w-full animate-pulse bg-border" : ""}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- private file behind a login, so it cannot go through the image optimiser */}
        <img src={url} alt={m.content || label} onLoad={() => setState("shown")} onError={gone} className="max-h-72 w-auto max-w-full" />
      </a>
    );
  }
  if (a.type === "video") {
    return (
      <div className="space-y-1">
        <video src={url} controls playsInline preload="metadata" onError={gone} className="aspect-video max-h-72 w-80 max-w-full rounded-md bg-foreground" />
        <p className="flex items-center gap-1.5 break-all text-xs text-muted-foreground"><FilmStrip size={14} className="shrink-0" /> {label}</p>
      </div>
    );
  }
  if (a.type === "audio") return <audio src={url} controls preload="none" onError={gone} className="max-w-full" />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2 rounded-md border border-border bg-card px-3 py-2 font-medium text-foreground hover:bg-muted">
      <FilePdf size={20} className="shrink-0 text-muted-foreground" />
      <span className="break-all">{label}</span>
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
