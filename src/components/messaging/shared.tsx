"use client";

import * as React from "react";
import { format, isThisYear, isToday, isTomorrow, isYesterday } from "date-fns";
import { Check, Checks, Clock, EnvelopeSimple, Question, WarningCircle, WhatsappLogo } from "@phosphor-icons/react";
import type { MessageStatus } from "@/models/Message";
import { cn } from "@/lib/utils";

export const BRANDS = [
  { value: "tzar", label: "Tzar" },
  { value: "adshalaa", label: "Adshalaa" },
  { value: "crownleaf", label: "CrownLeaf" },
  { value: "titepo", label: "Titepo" },
] as const;
export const brandLabel = (b: string) => BRANDS.find((x) => x.value === b)?.label ?? b;

/** Same ids and order as DEFAULT_KANBAN_STAGES, which cannot be imported here because that file opens the database. */
export const STAGES = [
  { id: "new-lead", name: "New Lead" },
  { id: "contacted", name: "Contacted" },
  { id: "discovery-call", name: "Discovery Call" },
  { id: "proposal-sent", name: "Proposal Sent" },
  { id: "negotiation", name: "Negotiation" },
  { id: "closed-won", name: "Closed Won" },
  { id: "closed-lost", name: "Closed Lost" },
] as const;

export const channelLabel = (c: string) => (c === "EMAIL" ? "Email" : "WhatsApp");
export function ChannelIcon({ channel, size = 16, className }: { channel: string; size?: number; className?: string }) {
  const Icon = channel === "EMAIL" ? EnvelopeSimple : WhatsappLogo;
  return <Icon size={size} className={cn("shrink-0 text-muted-foreground", className)} aria-label={channelLabel(channel)} />;
}

/** "10:42", "Yesterday", "28 Dec" */
export function shortTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isToday(d)) return format(d, "h:mm a");
  if (isYesterday(d)) return "Yesterday";
  return format(d, isThisYear(d) ? "d MMM" : "d MMM yyyy");
}

/** "today at 5:00 pm", "tomorrow at 9:00 am", "2 Jan at 9:00 am" */
export function longTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  const day = isToday(d) ? "today" : isTomorrow(d) ? "tomorrow" : isYesterday(d) ? "yesterday" : format(d, isThisYear(d) ? "d MMM" : "d MMM yyyy");
  return `${day} at ${format(d, "h:mm a")}`;
}

/** A value for <input type="datetime-local"> in the person's own timezone. */
export const toLocalInput = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");

const STATUS: Record<MessageStatus, { label: string; icon: React.ElementType; tone: string }> = {
  QUEUED: { label: "Sending", icon: Clock, tone: "text-muted-foreground" },
  PAUSED: { label: "Paused", icon: Clock, tone: "text-warning" },
  SENDING: { label: "Sending", icon: Clock, tone: "text-muted-foreground" },
  UNCONFIRMED: { label: "Not confirmed", icon: Question, tone: "text-warning" },
  SENT: { label: "Sent", icon: Check, tone: "text-muted-foreground" },
  DELIVERED: { label: "Delivered", icon: Checks, tone: "text-muted-foreground" },
  READ: { label: "Read", icon: Checks, tone: "text-info" },
  FAILED: { label: "Not sent", icon: WarningCircle, tone: "text-destructive" },
  CANCELLED: { label: "Cancelled", icon: WarningCircle, tone: "text-muted-foreground" },
};

export function StatusMark({ status, scheduled }: { status: MessageStatus; scheduled?: boolean }) {
  const s = STATUS[status];
  const Icon = s.icon;
  return (
    <span className={cn("inline-flex items-center gap-1", s.tone)}>
      <Icon size={14} weight="bold" aria-hidden="true" />
      {scheduled ? "Scheduled" : s.label}
    </span>
  );
}

export function Notice({ tone = "info", children, action }: { tone?: "info" | "warning" | "error"; children: React.ReactNode; action?: React.ReactNode }) {
  const look = {
    info: "border-border bg-muted text-foreground",
    warning: "border-warning/25 bg-warning-soft text-warning",
    error: "border-destructive/25 bg-destructive-soft text-destructive",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : undefined} className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border px-3 py-2.5 text-sm", look)}>
      <div className="min-w-52 flex-1">{children}</div>
      {action}
    </div>
  );
}

/** Loads something, and reloads it on a timer while the tab is in view. Old answers never replace newer ones. */
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, everyMs = 0) {
  const [data, setData] = React.useState<T>();
  const [error, setError] = React.useState<string>();
  const [loading, setLoading] = React.useState(true);
  const controller = React.useRef<AbortController | null>(null);

  const reload = React.useCallback(async () => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    try {
      const result = await load(mine.signal);
      if (mine.signal.aborted) return;
      setData(result);
      setError(undefined);
    } catch (err) {
      if (mine.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Something went wrong. Try again");
    }
    setLoading(false);
  }, [load]);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    void reload();
    const tick = () => document.visibilityState === "visible" && void reload();
    const timer = everyMs ? setInterval(tick, everyMs) : undefined;
    if (everyMs) document.addEventListener("visibilitychange", tick);
    return () => {
      controller.current?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [reload, everyMs]);

  return { data, error, loading, reload, setData };
}
