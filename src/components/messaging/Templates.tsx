"use client";

import * as React from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowsClockwise, MagnifyingGlass, Plus } from "@phosphor-icons/react";
import type { TemplateView } from "@/lib/messaging/types";
import { ConfirmDialog } from "@/components/invoices/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { selectClass } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { api, errorText } from "./api";
import { BRANDS, brandLabel, Notice } from "./shared";
import { useTemplates } from "./TemplateFields";

const STATUS: Record<string, { label: string; variant: "success" | "warning" | "destructive" | "secondary" }> = {
  APPROVED: { label: "Approved", variant: "success" },
  PENDING: { label: "Being reviewed", variant: "warning" },
  IN_APPEAL: { label: "Being reviewed", variant: "warning" },
  REJECTED: { label: "Rejected", variant: "destructive" },
  PAUSED: { label: "Paused by Meta", variant: "warning" },
  DISABLED: { label: "Stopped by Meta", variant: "destructive" },
};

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
  const { data, error, loading, reload } = useTemplates(brand);
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(25);
  const [syncing, setSyncing] = React.useState(false);
  const [removing, setRemoving] = React.useState<TemplateView>();
  const rows = (data?.templates ?? []).filter((t) => `${t.name} ${t.body}`.toLowerCase().includes(search.trim().toLowerCase()));

  const sync = async () => {
    setSyncing(true);
    try {
      const { count } = await api<{ count: number }>("POST", "/templates/sync", { business: brand });
      notify("success", `${count} ${count === 1 ? "template" : "templates"} loaded from Meta`);
    } catch (err) {
      notify("error", errorText(err));
    }
    setSyncing(false);
    void reload();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="WhatsApp templates"
        description="Wordings approved by Meta. WhatsApp needs one to start a conversation, for bulk messages and for follow-ups."
        actions={
          data?.connected && (
            <>
              <Button variant="outline" className="h-11" onClick={sync} disabled={syncing}><ArrowsClockwise size={18} className={cn(syncing && "animate-spin")} /> Refresh from Meta</Button>
              <Button asChild className="h-11"><Link href={`/messages/templates/new?brand=${brand}`}><Plus size={18} /> New template</Link></Button>
            </>
          )
        }
      />
      <div className="flex flex-wrap gap-3">
        <div className="relative w-full max-w-xs">
          <MagnifyingGlass size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <label htmlFor="tpl-search" className="sr-only">Search templates</label>
          <Input id="tpl-search" type="search" className="h-11 pl-9" placeholder="Search name or words" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
        {brands.length > 1 && (
          <select aria-label="Brand" value={brand} onChange={(e) => { setPicked(e.target.value); setPage(1); }} className={cn(selectClass, "h-11 w-auto")}>
            {brands.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {data && !data.connected && !loading && brand && <Notice>No WhatsApp number is connected for {brandLabel(brand)}, so it has no templates yet.</Notice>}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <Table>
          <TableHeader><TableRow><TableHead>Template</TableHead><TableHead>Message</TableHead><TableHead>Type</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={5}><Skeleton className="h-10 w-full" /></TableCell></TableRow>
            ) : (
              rows.slice((page - 1) * limit, page * limit).map((t) => {
                const s = STATUS[t.status] ?? { label: t.status.toLowerCase(), variant: "secondary" as const };
                return (
                  <TableRow key={t.id}>
                    <TableCell className="min-w-40"><span className="font-medium">{t.name.replace(/_/g, " ")}</span><span className="block text-muted-foreground">{t.language}</span></TableCell>
                    <TableCell className="min-w-64 max-w-md">
                      {t.headerMedia && <span className="text-muted-foreground">With a {t.headerMedia === "document" ? "PDF" : t.headerMedia === "image" ? "photo" : t.headerMedia}. </span>}
                      <span className="line-clamp-2">{t.body}</span>
                      {t.unsupported && <span className="block text-muted-foreground">{t.unsupported}</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap capitalize">{t.category.toLowerCase()}</TableCell>
                    <TableCell><Badge variant={s.variant}>{s.label}</Badge>{t.rejectedReason && t.rejectedReason !== "NONE" && <span className="mt-1 block text-muted-foreground">{t.rejectedReason.replace(/_/g, " ").toLowerCase()}</span>}</TableCell>
                    <TableCell className="text-right"><Button variant="ghost" className="h-11 text-destructive" onClick={() => setRemoving(t)}>Delete</Button></TableCell>
                  </TableRow>
                );
              })
            )}
            {!loading && rows.length === 0 && (
              <TableRow className="hover:bg-transparent"><TableCell colSpan={5} className="py-12 text-center text-muted-foreground">
                {search ? <Button variant="outline" onClick={() => setSearch("")}>Nothing matches. Clear search</Button> : data?.connected ? "No templates yet. Refresh from Meta, or create one." : "Connect a WhatsApp number first."}
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <Pagination page={page} totalPages={Math.max(1, Math.ceil(rows.length / limit))} total={rows.length} pageSize={limit} onPageChange={setPage} onPageSizeChange={(n) => { setLimit(n); setPage(1); }} label="templates" />
      {removing && (
        <ConfirmDialog
          title={`Delete ${removing.name.replace(/_/g, " ")}?`}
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
