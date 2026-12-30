"use client";

import * as React from "react";
import { CheckCircle, SpinnerGap, WarningCircle } from "@phosphor-icons/react";
import type { SenderView } from "@/lib/messaging/types";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { api, errorText } from "./api";
import { DAILY_LIMIT } from "./BulkForm";
import { BRANDS, brandLabel, ChannelIcon, channelLabel, longTime, Notice, useLoad } from "./shared";

interface Data {
  senders: SenderView[];
  server: { whatsappToken: boolean; appSecret: boolean; emailKey: boolean; timerSecret: boolean; timerAt?: string; timerWorking: boolean };
}
interface OptOuts {
  total: number;
  optOuts: { id: string; channel: string; contact: string; reason: string; at: string }[];
}

const NAME_STATUS: Record<string, string> = {
  APPROVED: "approved",
  AVAILABLE_WITHOUT_REVIEW: "approved",
  PENDING_REVIEW: "being reviewed by Meta",
  DECLINED: "refused by Meta",
  EXPIRED: "expired",
  NONE: "not reviewed yet",
};

export function Senders() {
  const { notify } = useToast();
  const load = React.useCallback((signal: AbortSignal) => api<Data>("GET", "/senders", undefined, signal), []);
  const { data, error, reload } = useLoad(load);
  const loadOptOuts = React.useCallback((signal: AbortSignal) => api<OptOuts>("GET", "/opt-outs", undefined, signal), []);
  const optOuts = useLoad(loadOptOuts);
  const [connecting, setConnecting] = React.useState<"WHATSAPP" | "EMAIL">();
  const [profile, setProfile] = React.useState<SenderView>();
  const [pinFor, setPinFor] = React.useState<SenderView>();
  const [removing, setRemoving] = React.useState<SenderView>();
  const [checking, setChecking] = React.useState<string>();

  const check = async (s: SenderView) => {
    setChecking(s._id);
    try {
      await api("PATCH", `/senders/${s._id}`, { action: "check" });
      notify("success", "Checked. The details are up to date");
    } catch (err) {
      notify("error", errorText(err));
    }
    setChecking(undefined);
    void reload();
  };

  const server = data?.server;
  const setup = server && [
    { ok: server.whatsappToken, text: "WhatsApp access token", good: "set", missing: "WHATSAPP_TOKEN is not set on the server" },
    { ok: server.appSecret, text: "WhatsApp app secret, for replies and delivery reports", good: "set", missing: "WHATSAPP_APP_SECRET is not set on the server" },
    { ok: server.emailKey, text: "Email service key", good: "set", missing: "BREVO_API_KEY is not set on the server" },
    {
      ok: server.timerWorking,
      text: "Timer for scheduled messages and follow-ups",
      missing: !server.timerSecret
        ? "CRON_SECRET is not set on the server, so they will not go out on time"
        : server.timerAt
          ? `stopped. It last ran ${longTime(server.timerAt)}, so they will not go out on time`
          : "has never run, so they will not go out on time",
    },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="Senders"
        description="The WhatsApp numbers and email addresses each brand sends from."
        actions={
          <>
            <Button variant="outline" className="h-11" onClick={() => setConnecting("EMAIL")}>Connect email</Button>
            <Button className="h-11" onClick={() => setConnecting("WHATSAPP")}>Connect WhatsApp</Button>
          </>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Skeleton className="h-48 w-full" />}
      {data && (
        <section aria-label="Connected senders" className="divide-y divide-border rounded-xl border border-border bg-card shadow-xs">
          {data.senders.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Nothing is connected yet. Connect a WhatsApp number or an email address to start sending.</p>}
          {data.senders.map((s) => {
            const limit = s.messagingLimit && DAILY_LIMIT[s.messagingLimit];
            const ready = s.channel === "EMAIL" || s.connection === "CONNECTED";
            return (
              <div key={s._id} className="space-y-3 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-foreground"><ChannelIcon channel={s.channel} size={18} /> {s.displayName}</h2>
                    <p className="mt-0.5 break-all text-sm text-muted-foreground">{brandLabel(s.business)}, {s.address}{s.replyTo && `, replies go to ${s.replyTo}`}</p>
                  </div>
                  <Badge variant={s.blockedReason ? "destructive" : ready ? "success" : "warning"}>{s.blockedReason ? "Stopped" : ready ? "Ready" : "Not registered"}</Badge>
                </div>
                {s.blockedReason && <Notice tone="error">{s.blockedReason}. Fix it at {s.channel === "EMAIL" ? "Brevo" : "Meta"}, then press Check now.</Notice>}
                {s.channel === "WHATSAPP" && (
                  <p className="text-sm text-muted-foreground">
                    Name {NAME_STATUS[s.nameStatus ?? ""] ?? "status unknown"}. Quality {s.quality && s.quality !== "UNKNOWN" ? s.quality.toLowerCase() : "not rated yet"}.
                    {limit ? ` Can start ${limit.toLocaleString("en-IN")} new conversations in 24 hours.` : s.messagingLimit === "TIER_UNLIMITED" ? " No daily limit." : ""}
                    {s.checkedAt && ` Checked ${longTime(s.checkedAt)}.`}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className="h-11" disabled={checking === s._id} onClick={() => check(s)}>{checking === s._id && <SpinnerGap size={16} className="animate-spin" />} Check now</Button>
                  {s.channel === "WHATSAPP" && <Button variant="outline" className="h-11" onClick={() => setProfile(s)}>Edit profile and logo</Button>}
                  {s.channel === "WHATSAPP" && !ready && <Button variant="outline" className="h-11" onClick={() => setPinFor(s)}>Register number</Button>}
                  <Button variant="ghost" className="h-11 text-destructive" onClick={() => setRemoving(s)}>Disconnect</Button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {setup && (
        <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
          <h2 className="text-base font-semibold text-foreground">Server setup</h2>
          <ul className="space-y-2 text-sm">
            {setup.map((x) => (
              <li key={x.text} className="flex items-start gap-2">
                {x.ok ? <CheckCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-success" /> : <WarningCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-warning" />}
                <span className="text-foreground">{x.text}: {x.ok ? (x.good ?? "working") : <span className="text-muted-foreground">{x.missing}</span>}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
        <div>
          <h2 className="text-base font-semibold text-foreground">People who are not messaged</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">They asked us to stop, or their email address does not work. They are left out for all four brands. If someone asks to hear from us again, open their conversation in the inbox.</p>
        </div>
        {optOuts.error && <Notice tone="error">{optOuts.error}</Notice>}
        {optOuts.data?.total === 0 && <p className="text-sm text-muted-foreground">Nobody so far.</p>}
        {optOuts.data && optOuts.data.total > 0 && (
          <>
            <ul className="max-h-80 divide-y divide-border overflow-y-auto text-sm" tabIndex={0} aria-label="Opted out">
              {optOuts.data.optOuts.map((o) => (
                <li key={o.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2.5">
                  <span className="font-medium text-foreground">{o.contact}</span>
                  <span className="text-muted-foreground">{channelLabel(o.channel)}, {o.reason}, {longTime(o.at)}</span>
                </li>
              ))}
            </ul>
            {optOuts.data.total > optOuts.data.optOuts.length && <p className="text-sm text-muted-foreground">Showing the latest {optOuts.data.optOuts.length} of {optOuts.data.total}.</p>}
          </>
        )}
      </section>

      {connecting && <ConnectDialog channel={connecting} taken={data?.senders ?? []} onClose={() => setConnecting(undefined)} onDone={() => { setConnecting(undefined); void reload(); }} />}
      {profile && <ProfileDialog sender={profile} onClose={() => setProfile(undefined)} />}
      {pinFor && <PinDialog sender={pinFor} onClose={() => setPinFor(undefined)} onDone={() => { setPinFor(undefined); void reload(); }} />}
      {removing && (
        <ConfirmDialog
          title={`Disconnect ${removing.address}?`}
          message="Its scheduled messages and follow-ups are cancelled, and bulk messages still going out are paused. Nothing changes at Meta or Brevo, and past conversations stay here."
          confirmLabel="Disconnect"
          onClose={() => setRemoving(undefined)}
          onConfirm={async () => {
            const s = removing;
            setRemoving(undefined);
            try {
              await api("DELETE", `/senders/${s._id}`);
              notify("success", "Disconnected");
            } catch (err) {
              notify("error", errorText(err));
            }
            void reload();
          }}
        />
      )}
    </div>
  );
}

function ConnectDialog({ channel, taken, onClose, onDone }: { channel: "WHATSAPP" | "EMAIL"; taken: SenderView[]; onClose: () => void; onDone: () => void }) {
  const { notify } = useToast();
  const whatsapp = channel === "WHATSAPP";
  const [business, setBusiness] = React.useState<string>("tzar");
  const [wabaId, setWabaId] = React.useState("");
  const [asked, setAsked] = React.useState("");
  const load = React.useCallback(
    (signal: AbortSignal) =>
      api<{ wabaId?: string; phones?: { id: string; display_phone_number: string; verified_name?: string }[]; emails?: { name: string; email: string }[] }>("GET", whatsapp ? `/senders/available?channel=WHATSAPP&wabaId=${asked}` : "/senders/available?channel=EMAIL", undefined, signal),
    [whatsapp, asked]
  );
  const { data, error, loading } = useLoad(load);
  const [picked, setPicked] = React.useState("");
  const [name, setName] = React.useState("");
  const [replyTo, setReplyTo] = React.useState("");
  const [problem, setProblem] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);
  const replaces = taken.find((s) => s.business === business && s.channel === channel);

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked) return setProblem(whatsapp ? "Choose a number" : "Choose an address");
    if (!whatsapp && name.trim().length < 2) return setProblem("Enter the name people will see");
    setBusy(true);
    setProblem(undefined);
    try {
      await api("POST", "/senders", whatsapp ? { channel, business, wabaId: data!.wabaId, phoneNumberId: picked } : { channel, business, address: picked, displayName: name, replyTo });
      notify("success", "Connected");
      onDone();
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={connect} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>Connect {whatsapp ? "a WhatsApp number" : "an email address"}</DialogTitle>
            <DialogDescription>{whatsapp ? "The number must already be in your WhatsApp account at Meta." : "The address must already be verified under Senders in Brevo."}</DialogDescription>
          </DialogHeader>
          <Field label="Brand" htmlFor="cn-brand"><Select id="cn-brand" value={business} onChange={(e) => setBusiness(e.target.value)}>{BRANDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}</Select></Field>
          {replaces && <Notice tone="warning">{brandLabel(business)} already sends from {replaces.address}. This replaces it.</Notice>}
          {whatsapp && (
            <Field label="WhatsApp account id" htmlFor="cn-waba" hint="Shown in WhatsApp Manager. Leave it empty to use the one set on the server.">
              <div className="flex gap-2">
                <Input id="cn-waba" inputMode="numeric" value={wabaId} onChange={(e) => setWabaId(e.target.value)} />
                <Button type="button" variant="outline" onClick={() => { setPicked(""); setAsked(wabaId.trim()); }}>Find numbers</Button>
              </div>
            </Field>
          )}
          {loading ? (
            <Skeleton className="h-10 w-full" />
          ) : error ? (
            <Notice tone="error">{error}</Notice>
          ) : (data?.phones ?? data?.emails ?? []).length === 0 ? (
            <Notice>{whatsapp ? "This WhatsApp account has no numbers yet. Add one in WhatsApp Manager first." : "Brevo has no verified addresses yet."}</Notice>
          ) : (
            <Field label={whatsapp ? "Number" : "Address"} htmlFor="cn-pick">
              <Select id="cn-pick" value={picked} onChange={(e) => { setPicked(e.target.value); if (!whatsapp && !name) setName(data?.emails?.find((x) => x.email === e.target.value)?.name ?? ""); }}>
                <option value="">Choose one</option>
                {data?.phones?.map((p) => <option key={p.id} value={p.id}>{p.display_phone_number}{p.verified_name ? ` (${p.verified_name})` : ""}</option>)}
                {data?.emails?.map((m) => <option key={m.email} value={m.email}>{m.email}</option>)}
              </Select>
            </Field>
          )}
          {!whatsapp && (
            <>
              <Field label="Sender name" htmlFor="cn-name"><Input id="cn-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Tzar Digital Agency" /></Field>
              <Field label="Replies go to" htmlFor="cn-reply" hint="Email replies arrive in this mailbox, not in the CRM. Leave it empty to use the same address."><Input id="cn-reply" type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} /></Field>
            </>
          )}
          {problem && <Notice tone="error">{problem}</Notice>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <SpinnerGap size={18} className="animate-spin" />} {whatsapp ? "Connect number" : "Connect address"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PinDialog({ sender, onClose, onDone }: { sender: SenderView; onClose: () => void; onDone: () => void }) {
  const { notify } = useToast();
  const [pin, setPin] = React.useState("");
  const [problem, setProblem] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);
  const register = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(pin)) return setProblem("The PIN has 6 digits");
    setBusy(true);
    try {
      await api("PATCH", `/senders/${sender._id}`, { action: "register", pin });
      notify("success", "The number is registered");
      onDone();
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={register} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>Register {sender.address}</DialogTitle>
            <DialogDescription>This turns on sending from the CRM. The number will stop working in the WhatsApp app on a phone.</DialogDescription>
          </DialogHeader>
          <Field label="Two-step PIN" htmlFor="pin" hint="If the number already has a two-step PIN, enter that one. If not, choose 6 digits and keep them safe: they become its PIN.">
            <Input id="pin" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value)} />
          </Field>
          {problem && <Notice tone="error">{problem}</Notice>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <SpinnerGap size={18} className="animate-spin" />} Register number</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface MetaProfile {
  about?: string;
  address?: string;
  description?: string;
  email?: string;
  websites?: string[];
  vertical?: string;
  profile_picture_url?: string;
}
const VERTICALS = [["PROF_SERVICES", "Professional services"], ["EDU", "Education"], ["RETAIL", "Shopping and retail"], ["EVENT_PLAN", "Events"], ["ENTERTAIN", "Entertainment"], ["APPAREL", "Clothing"], ["OTHER", "Other"]];

function ProfileDialog({ sender, onClose }: { sender: SenderView; onClose: () => void }) {
  const { notify } = useToast();
  const load = React.useCallback((signal: AbortSignal) => api<{ profile: MetaProfile }>("GET", `/senders/${sender._id}/profile`, undefined, signal), [sender._id]);
  const { data, error } = useLoad(load);
  const [problem, setProblem] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);
  const [logo, setLogo] = React.useState<string>();
  React.useEffect(() => () => { if (logo) URL.revokeObjectURL(logo); }, [logo]);

  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      await api("POST", `/senders/${sender._id}/profile`, new FormData(e.currentTarget));
      notify("success", "WhatsApp profile updated");
      onClose();
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  };
  const p = data?.profile;
  const picture = logo ?? p?.profile_picture_url;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>WhatsApp profile</DialogTitle>
          <DialogDescription>What people see when they open {sender.displayName} in WhatsApp. The name itself is changed in WhatsApp Manager, because Meta reviews it.</DialogDescription>
        </DialogHeader>
        {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
        {!p && !error && <Skeleton className="mt-4 h-80 w-full" />}
        {p && (
          <form onSubmit={save} className="mt-4 space-y-4" noValidate>
            <div className="flex items-center gap-4">
              <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-muted text-xs text-muted-foreground">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview, or a short-lived address at Meta */}
                {picture ? <img src={picture} alt="Current logo" className="size-full object-cover" /> : "No logo"}
              </div>
              <Field label="Logo" htmlFor="pf-logo" hint="A square JPG or PNG, at least 640 pixels wide, up to 4 MB.">
                <input id="pf-logo" name="logo" type="file" accept="image/jpeg,image/png" onChange={(e) => setLogo(e.target.files?.[0] && URL.createObjectURL(e.target.files[0]))} className="block w-full text-sm text-foreground file:mr-3 file:h-10 file:cursor-pointer file:rounded-lg file:border file:border-input file:bg-card file:px-3 file:text-sm file:font-medium" />
              </Field>
            </div>
            <Field label="About" htmlFor="pf-about"><Input id="pf-about" name="about" maxLength={139} defaultValue={p.about} /></Field>
            <Field label="Description" htmlFor="pf-desc"><Textarea id="pf-desc" name="description" rows={3} maxLength={512} defaultValue={p.description} /></Field>
            <Field label="Address" htmlFor="pf-addr"><Textarea id="pf-addr" name="address" rows={2} maxLength={256} defaultValue={p.address} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email" htmlFor="pf-email"><Input id="pf-email" name="email" type="email" maxLength={128} defaultValue={p.email} /></Field>
              <Field label="Business type" htmlFor="pf-vert"><Select id="pf-vert" name="vertical" defaultValue={VERTICALS.some(([v]) => v === p.vertical) ? p.vertical : "OTHER"}>{VERTICALS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
              <Field label="Website" htmlFor="pf-w1"><Input id="pf-w1" name="website1" type="url" placeholder="https://" defaultValue={p.websites?.[0]} /></Field>
              <Field label="Second website" htmlFor="pf-w2"><Input id="pf-w2" name="website2" type="url" placeholder="https://" defaultValue={p.websites?.[1]} /></Field>
            </div>
            {problem && <Notice tone="error">{problem}</Notice>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy && <SpinnerGap size={18} className="animate-spin" />} Save profile</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
