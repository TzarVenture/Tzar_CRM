"use client";

import * as React from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowsClockwise, CaretRight, Plus, Trash } from "@phosphor-icons/react";
import type { TemplateView } from "@/lib/messaging/types";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form-field";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { api, errorText } from "./api";
import { FilterTabs, ListEmpty, ListSkeleton, SearchBox, usePage } from "./lists";
import { BRANDS, brandLabel, Notice } from "./shared";
import { TemplatePreview, useTemplates } from "./TemplateFields";

type Group = "approved" | "review" | "stopped";
const STATUS: Record<string, { label: string; variant: "success" | "warning" | "destructive" | "secondary"; group: Group }> = {
  APPROVED: { label: "Approved", variant: "success", group: "approved" },
  PENDING: { label: "Being reviewed", variant: "warning", group: "review" },
  IN_APPEAL: { label: "Being reviewed", variant: "warning", group: "review" },
  REJECTED: { label: "Rejected", variant: "destructive", group: "stopped" },
  PAUSED: { label: "Paused by Meta", variant: "warning", group: "stopped" },
  DISABLED: { label: "Stopped by Meta", variant: "destructive", group: "stopped" },
};
/** Meta can add a status we do not know. It is shown as it came, under the tab for templates that cannot be used. */
const statusOf = (t: TemplateView) => STATUS[t.status] ?? { label: t.status.replace(/_/g, " ").toLowerCase() || "Unknown", variant: "secondary" as const, group: "stopped" as const };
const LANGUAGES: Record<string, string> = { en: "English", en_US: "English (US)", en_GB: "English (UK)", hi: "Hindi", mr: "Marathi", gu: "Gujarati" };
const languageOf = (t: TemplateView) => LANGUAGES[t.language] ?? t.language;
const nameOf = (t: TemplateView) => t.name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const typeOf = (t: TemplateView) => t.category.charAt(0) + t.category.slice(1).toLowerCase();
const mediaOf = (t: TemplateView) => (t.headerMedia ? `With a ${t.headerMedia === "document" ? "PDF" : t.headerMedia === "image" ? "photo" : t.headerMedia}` : "");
const reasonOf = (t: TemplateView) => (t.rejectedReason && t.rejectedReason !== "NONE" ? t.rejectedReason.replace(/_/g, " ").toLowerCase() : "");

/** The brands this person may work with. Owners see all of them. */
export function useBrands() {
  const { data: session } = useSession();
  const user = session?.user as { role?: string; allowedBusinesses?: string[] } | undefined;
  if (!user) return [];
  return BRANDS.filter((b) => user.role === "SUPER_ADMIN" || user.role === "ADMIN" || !user.allowedBusinesses || user.allowedBusinesses.includes(b.value));
}

export function Templates() {
  const brands = useBrands();
  const { notify } = useToast();
  const [picked, setPicked] = React.useState("");
  const brand = picked || brands[0]?.value;
  const { data, error, reload } = useTemplates(brand);
  const [search, setSearch] = React.useState("");
  const [group, setGroup] = React.useState<Group | "">("");
  const [limit, setLimit] = React.useState(25);
  const [wantedPage, setPage] = usePage(`${brand}|${search}|${group}|${limit}`);
  const [syncing, setSyncing] = React.useState(false);
  const [opened, setOpened] = React.useState<TemplateView>();
  const [removing, setRemoving] = React.useState<TemplateView>();

  const q = search.trim().toLowerCase();
  const found = (data?.templates ?? []).filter((t) => `${nameOf(t)} ${t.name} ${t.body}`.toLowerCase().includes(q));
  const rows = group ? found.filter((t) => statusOf(t).group === group) : found;
  const totalPages = Math.max(1, Math.ceil(rows.length / limit));
  const page = Math.min(wantedPage, totalPages);
  const shown = rows.slice((page - 1) * limit, page * limit);
  const count = (g: Group) => (data ? found.filter((t) => statusOf(t).group === g).length : undefined);

  const sync = async () => {
    setSyncing(true);
    try {
      const { count: n } = await api<{ count: number }>("POST", "/templates/sync", { business: brand });
      notify("success", `${n} ${n === 1 ? "template" : "templates"} loaded from Meta`);
    } catch (err) {
      notify("error", errorText(err));
    }
    setSyncing(false);
    void reload();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="WhatsApp templates"
        description="WhatsApp needs a wording approved by Meta to start a conversation."
        actions={
          data?.connected && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="h-11" onClick={sync} disabled={syncing}><ArrowsClockwise size={18} className={cn(syncing && "animate-spin")} /> Refresh from Meta</Button>
              <Button asChild className="h-11"><Link href={`/messages/templates/new?brand=${brand}`}><Plus size={18} /> New template</Link></Button>
            </div>
          )
        }
      />
      <div className="flex flex-wrap gap-2">
        <SearchBox id="tpl-search" label="Search templates" placeholder="Search name or words" value={search} onChange={setSearch} />
        {brands.length > 1 && (
          <Select aria-label="Brand" value={brand} onChange={(e) => setPicked(e.target.value)} className="h-11 sm:w-44">
            {brands.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </Select>
        )}
      </div>
      {error && <Notice tone="error" action={<Button size="sm" variant="outline" onClick={() => void reload()}>Try again</Button>}>{error}</Notice>}

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <FilterTabs label="Status" value={group} onChange={setGroup} tabs={[{ key: "", label: "All", count: data ? found.length : undefined }, { key: "approved", label: "Approved", count: count("approved") }, { key: "review", label: "Being reviewed", count: count("review") }, { key: "stopped", label: "Cannot be used", count: count("stopped") }]} />
        {!brand || !data ? (
          !error && <ListSkeleton />
        ) : !data.connected ? (
          <ListEmpty>No WhatsApp number is connected for {brandLabel(brand)}, so it has no templates yet.</ListEmpty>
        ) : rows.length === 0 ? (
          q || group ? (
            <ListEmpty action={<Button variant="outline" onClick={() => { setSearch(""); setGroup(""); }}>Show all templates</Button>}>No templates match.</ListEmpty>
          ) : (
            <ListEmpty action={<Button asChild variant="outline"><Link href={`/messages/templates/new?brand=${brand}`}>Write the first template</Link></Button>}>No templates yet. If you made some at Meta, press Refresh from Meta.</ListEmpty>
          )
        ) : (
          <div className="text-sm">
            <ul className="divide-y divide-border xl:hidden">
              {shown.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => setOpened(t)} className="block w-full cursor-pointer space-y-1.5 p-4 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40">
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0 text-base font-semibold text-foreground [overflow-wrap:anywhere]">{nameOf(t)}</span>
                      <span className="flex shrink-0 items-center gap-1"><Badge variant={statusOf(t).variant}>{statusOf(t).label}</Badge><CaretRight size={18} className="text-muted-foreground" aria-hidden="true" /></span>
                    </span>
                    <span className="block text-muted-foreground">{[typeOf(t), languageOf(t), mediaOf(t)].filter(Boolean).join(" · ")}</span>
                    <span className="line-clamp-3 text-foreground [overflow-wrap:anywhere]">{t.body}</span>
                  </button>
                </li>
              ))}
            </ul>
            <table className="hidden w-full border-collapse text-left xl:table">
              <thead><tr className="border-b border-border text-muted-foreground"><th className="py-3 pl-4 pr-3 font-medium">Template</th><th className="px-3 py-3 font-medium">Message</th><th className="px-3 py-3 font-medium">Type</th><th className="px-3 py-3 font-medium">Status</th><th className="w-12"><span className="sr-only">Open</span></th></tr></thead>
              <tbody className="divide-y divide-border">
                {shown.map((t) => (
                  <tr key={t.id} className="cursor-pointer align-top hover:bg-muted" onClick={() => setOpened(t)}>
                    <td className="max-w-64 py-3.5 pl-4 pr-3"><button type="button" className="cursor-pointer text-left font-semibold text-foreground outline-none [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:ring-ring/40">{nameOf(t)}</button><p className="mt-0.5 text-muted-foreground">{languageOf(t)}</p></td>
                    <td className="max-w-lg px-3 py-3.5"><p className="line-clamp-2 text-foreground [overflow-wrap:anywhere]">{t.body}</p>{mediaOf(t) && <p className="mt-0.5 text-muted-foreground">{mediaOf(t)}</p>}</td>
                    <td className="whitespace-nowrap px-3 py-3.5 text-foreground">{typeOf(t)}</td>
                    <td className="px-3 py-3.5"><Badge variant={statusOf(t).variant}>{statusOf(t).label}</Badge></td>
                    <td className="py-3.5 pr-4"><CaretRight size={18} className="ml-auto text-muted-foreground" aria-hidden="true" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {rows.length > 0 && <Pagination page={page} totalPages={totalPages} total={rows.length} pageSize={limit} onPageChange={setPage} onPageSizeChange={setLimit} label="templates" />}

      <Dialog open={Boolean(opened)} onOpenChange={(o) => !o && setOpened(undefined)}>
        {opened && (
          <DialogContent className="space-y-4" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); /* not on Delete */ }}>
            <DialogHeader>
              <DialogTitle className="pr-8 [overflow-wrap:anywhere]">{nameOf(opened)}</DialogTitle>
              <DialogDescription>{[typeOf(opened), languageOf(opened), statusOf(opened).label].join(" · ")}</DialogDescription>
            </DialogHeader>
            {reasonOf(opened) && <Notice tone="error">Meta&apos;s reason: {reasonOf(opened)}.</Notice>}
            {opened.unsupported && <Notice tone="warning">{opened.unsupported}</Notice>}
            <TemplatePreview title="Message" template={opened} variables={[]} lead={{}} />
            {opened.variableKeys.length > 0 && <p className="text-sm text-muted-foreground">The numbers in brackets are blanks. You choose what goes in them, such as the first name, when you send.</p>}
            <div className="flex justify-end border-t border-border pt-4">
              <Button variant="outline" className="h-11 text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={() => { setRemoving(opened); setOpened(undefined); }}><Trash size={18} /> Delete template</Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
      {removing && (
        <ConfirmDialog
          title={`Delete ${nameOf(removing)}?`}
          message="It is deleted at Meta too, and the same name cannot be used again for 30 days. Follow-up messages that use it will not be sent."
          confirmLabel="Delete template"
          onClose={() => setRemoving(undefined)}
          onConfirm={async () => {
            const t = removing;
            setRemoving(undefined);
            try {
              await api("DELETE", `/templates/${t.id}`);
              notify("success", "Template deleted");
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
