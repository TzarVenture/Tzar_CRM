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

export { STAGES } from "@/lib/lead-stages";

export const channelLabel = (c: string) => (c === "EMAIL" ? "Email" : "WhatsApp");
export function ChannelIcon({ channel, size = 16, className }: { channel: string; size?: number; className?: string }) {
  const Icon = channel === "EMAIL" ? EnvelopeSimple : WhatsappLogo;
  return <Icon size={size} className={cn("shrink-0 text-muted-foreground", className)} aria-label={channelLabel(channel)} />;
}

/** "10:42", "Yesterday", "28 Dec" */
export function shortTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isToday(d)) return format(d, "h:mm aaa");
  if (isYesterday(d)) return "Yesterday";
  return format(d, isThisYear(d) ? "d MMM" : "d MMM yyyy");
}

/** "Today", "Yesterday", "28 December" */
export function dayName(iso: string): string {
  const d = new Date(iso);
  return isToday(d) ? "Today" : isYesterday(d) ? "Yesterday" : format(d, isThisYear(d) ? "d MMMM" : "d MMMM yyyy");
}
export const clock = (iso: string) => format(new Date(iso), "h:mm aaa");

/** "today at 5:00 pm", "tomorrow at 9:00 am", "2 Jan at 9:00 am" */
export function longTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  const day = isToday(d) ? "today" : isTomorrow(d) ? "tomorrow" : isYesterday(d) ? "yesterday" : format(d, isThisYear(d) ? "d MMM" : "d MMM yyyy");
  return `${day} at ${format(d, "h:mm aaa")}`;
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

/** The last answer for each thing opened, so going back to it shows straight away while a fresh copy loads. */
const remembered = new Map<string, unknown>();
const REMEMBER = 60;
const STUCK_MS = 30_000;

/** Leave out the value to forget it. */
export function remember(key: string, value?: unknown) {
  remembered.delete(key);
  if (value === undefined) return;
  remembered.set(key, value);
  if (remembered.size > REMEMBER) remembered.delete(remembered.keys().next().value!);
}

/**
 * Loads something, and reloads it on a timer while the tab is in view. The answer belongs to the `load` it came
 * from, so changing a filter never shows the previous filter's answer. Give a `key` to remember it between visits.
 * `every` can depend on the answer, to ask more often while something is on its way.
 */
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, every: number | ((data: T | undefined) => number) = 0, key?: string) {
  const [state, setState] = React.useState<{ from: unknown; data?: T; error?: string }>();
  const running = React.useRef<{ controller: AbortController; since: number } | null>(null);

  const reload = React.useCallback(async () => {
    running.current?.controller.abort();
    const controller = new AbortController();
    const mine = { controller, since: Date.now() };
    running.current = mine;
    try {
      const data = await load(controller.signal);
      if (controller.signal.aborted) return;
      if (key) remember(key, data);
      setState({ from: load, data });
    } catch (err) {
      if (controller.signal.aborted) return;
      const error = err instanceof Error ? err.message : "Something went wrong. Try again";
      setState((s) => ({ from: load, data: s?.from === load ? s.data : undefined, error }));
    } finally {
      if (running.current === mine) running.current = null;
    }
  }, [load, key]);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is only set once the answer arrives
    void reload();
    return () => running.current?.controller.abort();
  }, [reload]);

  const current = state?.from === load ? state : undefined;
  const data = current?.data ?? (key ? (remembered.get(key) as T | undefined) : undefined);
  const everyMs = typeof every === "function" ? every(data) : every;

  React.useEffect(() => {
    if (!everyMs) return;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      // A slow answer is still on its way. Asking again would throw it away, and it might never arrive
      if (running.current && Date.now() - running.current.since < STUCK_MS) return;
      void reload();
    };
    const timer = setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [reload, everyMs]);

  return { data, error: current?.error, loading: !current, reload };
}
