"use client";

import * as React from "react";
import Link from "next/link";
import type { TemplateVariable } from "@/models/FollowUpPlan";
import type { TemplateView } from "@/lib/messaging/types";
import { LEAD_FIELDS, resolveVariable, type LeadLike } from "@/lib/messaging/personalise";
import { Field, Select } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type UploadedFile } from "./api";
import { FilePicker } from "./FilePicker";
import { Notice, useLoad } from "./shared";

export interface TemplateChoice {
  template?: TemplateView;
  variables: TemplateVariable[];
  file?: UploadedFile;
  fileLink?: string;
}

export const emptyChoice: TemplateChoice = { variables: [] };

/** The first blank is nearly always the name, and the second what they asked about. */
const startingVariables = (t: TemplateView): TemplateVariable[] =>
  t.variableKeys.map((key, i) => {
    const name = key.split(":")[1].toLowerCase();
    const guess = name.includes("name") || (name === "1" && i === 0) ? "firstName" : name.includes("service") || name.includes("course") || i === 1 ? "service" : "text";
    return { key, source: guess, text: "" };
  });

export function templateReady(c: TemplateChoice, file: "upload" | "link" = "upload"): boolean {
  if (!c.template) return false;
  if (c.template.headerMedia && !(file === "upload" ? c.file : c.fileLink)) return false;
  return c.variables.every((v) => v.source !== "text" || v.text.trim());
}

/** The message as the person will read it. */
export const templateText = (c: TemplateChoice, lead: LeadLike) =>
  (c.template?.body ?? "").replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (whole, name) => {
    const v = c.variables.find((x) => x.key === `body:${name}`);
    return v ? resolveVariable(v.source, v.text, lead) : whole;
  });

export function toDraft(c: TemplateChoice) {
  return {
    templateName: c.template?.name,
    templateLanguage: c.template?.language,
    variables: c.variables,
    ...(c.file ? { uploadId: c.file.id } : {}),
    ...(c.fileLink ? { fileLink: c.fileLink, fileType: c.template?.headerMedia } : {}),
  };
}

export function useTemplates(business: string | undefined, enabled = true) {
  const load = React.useCallback(
    async (signal: AbortSignal) =>
      business && enabled
        ? api<{ connected: boolean; templates: TemplateView[] }>("GET", `/templates?business=${business}`, undefined, signal)
        : { connected: false, templates: [] },
    [business, enabled]
  );
  return useLoad(load, 0, business && enabled ? `templates?${business}` : undefined);
}

/** Picks an approved template, fills its blanks and shows exactly what the person will receive. */
export function TemplateFields({
  business,
  value,
  onChange,
  lead,
  fileMode = "upload",
  idPrefix = "tpl",
  onBusy,
  previewClass,
}: {
  business: string;
  value: TemplateChoice;
  onChange: (c: TemplateChoice) => void;
  /** Used for the preview */
  lead: LeadLike;
  /** Follow-up plans run for months, longer than an uploaded file lasts, so they use a link */
  fileMode?: "upload" | "link";
  idPrefix?: string;
  onBusy?: (busy: boolean) => void;
  /** Where the page shows its own preview, this hides the one under the fields */
  previewClass?: string;
}) {
  const { data, error, loading } = useTemplates(business);
  // An upload can finish long after it began. By then the blanks may have changed, so add the file to the newest values.
  const latest = React.useRef(value);
  React.useEffect(() => {
    latest.current = value;
  }, [value]);
  if (loading && !data) return <Skeleton className="h-10 w-full" />;
  if (error) return <Notice tone="error">{error}</Notice>;
  const usable = (data?.templates ?? []).filter((t) => t.status === "APPROVED" && !t.unsupported);
  if (!usable.length) {
    return (
      <Notice action={<Link href="/messages/templates" className="font-medium text-foreground underline underline-offset-4">Open templates</Link>}>
        There are no approved templates for this brand yet. WhatsApp needs one to start a conversation.
      </Notice>
    );
  }
  const t = value.template;
  const set = (i: number, patch: Partial<TemplateVariable>) =>
    onChange({ ...value, variables: value.variables.map((v, n) => (n === i ? { ...v, ...patch } : v)) });

  return (
    <div className="space-y-4">
      <Field label="Template" htmlFor={`${idPrefix}-template`}>
        <Select
          id={`${idPrefix}-template`}
          value={t?.id ?? ""}
          onChange={(e) => {
            const next = usable.find((x) => x.id === e.target.value);
            onChange(next ? { template: next, variables: startingVariables(next) } : emptyChoice);
          }}
        >
          <option value="">Choose a template</option>
          {usable.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name.replace(/_/g, " ")} ({x.language}, {x.category.toLowerCase()}
              {x.headerMedia ? `, with ${x.headerMedia === "document" ? "PDF" : x.headerMedia === "image" ? "photo" : "video"}` : ""})
            </option>
          ))}
        </Select>
      </Field>

      {t?.headerMedia &&
        t.headerMedia !== "audio" &&
        (fileMode === "upload" ? (
          <FilePicker key={t.id} value={value.file} onChange={(file) => onChange({ ...latest.current, file })} business={business} channel="WHATSAPP" only={t.headerMedia} onBusy={onBusy} />
        ) : (
          <Field
            label={`Link to the ${t.headerMedia === "document" ? "PDF" : t.headerMedia === "image" ? "photo" : "video"}`}
            htmlFor={`${idPrefix}-link`}
            hint="A public web address, such as a brochure on your website. Uploaded files expire, so a plan needs a link."
          >
            <Input id={`${idPrefix}-link`} type="url" inputMode="url" placeholder="https://" value={value.fileLink ?? ""} onChange={(e) => onChange({ ...value, fileLink: e.target.value })} />
          </Field>
        ))}

      {value.variables.map((v, i) => (
        <div key={v.key} className="grid gap-3 sm:grid-cols-2">
          <Field label={`Blank {{${v.key.split(":")[1]}}}`} htmlFor={`${idPrefix}-src-${i}`}>
            <Select id={`${idPrefix}-src-${i}`} value={v.source} onChange={(e) => set(i, { source: e.target.value })}>
              {LEAD_FIELDS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
              <option value="text">Type my own words</option>
            </Select>
          </Field>
          <Field label={v.source === "text" ? "Words" : "If we don't have it"} htmlFor={`${idPrefix}-txt-${i}`}>
            <Input
              id={`${idPrefix}-txt-${i}`}
              value={v.text}
              placeholder={v.source === "text" ? "" : LEAD_FIELDS.find((f) => f.key === v.source)?.fallback}
              onChange={(e) => set(i, { text: e.target.value })}
            />
          </Field>
        </div>
      ))}

      {t && <div className={previewClass}><TemplatePreview template={t} variables={value.variables} lead={lead} fileName={value.file?.fileName ?? value.fileLink} /></div>}
    </div>
  );
}

/** The message on a quiet background, the way the person will see it. */
export function MessagePreview({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <figure className="space-y-1.5">
      <figcaption className="text-sm font-medium text-foreground">{title}</figcaption>
      <div className="rounded-lg bg-muted p-3">
        <div className="max-w-sm space-y-2 rounded-lg border border-border bg-card p-3 text-sm text-foreground">{children}</div>
      </div>
    </figure>
  );
}

export function TemplatePreview({ template: t, variables, lead, fileName, title }: { template: TemplateView; variables: TemplateVariable[]; lead: LeadLike; fileName?: string; title?: string }) {
  const fill = (part: string, text: string) =>
    text.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, name: string) => {
      const v = variables.find((x) => x.key === `${part}:${name}`);
      return (v && resolveVariable(v.source, v.text, lead)) || whole;
    });
  return (
    <MessagePreview title={title ?? `Preview${lead.fullName ? ` for ${lead.fullName}` : ""}`}>
          {t.headerMedia && (
            <p className="truncate rounded-md bg-muted px-3 py-2 text-muted-foreground">
              {fileName || (t.headerMedia === "document" ? "PDF goes here" : t.headerMedia === "image" ? "Photo goes here" : "Video goes here")}
            </p>
          )}
          {t.headerText && <p className="font-semibold">{fill("header", t.headerText)}</p>}
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{fill("body", t.body) || "Your message"}</p>
          {t.footer && <p className="text-xs text-muted-foreground">{t.footer}</p>}
          {t.buttons.map((b) => (
            <p key={b.text} className="border-t border-border pt-2 text-center font-medium text-info">
              {b.text}
            </p>
          ))}
    </MessagePreview>
  );
}
