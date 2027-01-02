"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SpinnerGap } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { api, errorText, type UploadedFile } from "./api";
import { FilePicker } from "./FilePicker";
import { FormCard, FormPage } from "./forms";
import { TemplatePreview } from "./TemplateFields";
import { useBrands } from "./Templates";
import { Notice } from "./shared";

type Header = "none" | "image" | "video" | "document";

export function TemplateForm() {
  const router = useRouter();
  const { notify } = useToast();
  const brands = useBrands();
  const [picked, setPicked] = React.useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("brand") ?? ""));
  const brand = brands.some((b) => b.value === picked) ? picked : (brands[0]?.value ?? "");
  const [name, setName] = React.useState("");
  const [language, setLanguage] = React.useState("en");
  const [category, setCategory] = React.useState("MARKETING");
  const [header, setHeader] = React.useState<Header>("none");
  const [file, setFile] = React.useState<UploadedFile>();
  const [body, setBody] = React.useState("");
  const [examples, setExamples] = React.useState<string[]>([]);
  const [footer, setFooter] = React.useState("Reply STOP to opt out");
  const [replies, setReplies] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [uploading, setUploading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const blanks = [...new Set([...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  const quickReplies = replies.split(",").map((r) => r.trim()).filter(Boolean);
  const metaName = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (!metaName) return setError("Give the template a name");
    if (!body.trim()) return setError("Write the message");
    if (blanks.some((_, i) => !examples[i]?.trim())) return setError("Give an example for every blank");
    if (uploading) return setError("Wait for the file to finish uploading");
    if (header !== "none" && !file) return setError("Attach a sample file. Meta looks at it when reviewing");
    if (quickReplies.length > 3) return setError("A template can have up to 3 reply buttons");
    setBusy(true);
    try {
      await api("POST", "/templates", { business: brand, name: metaName, language, category, header, uploadId: file?.id, body, examples: blanks.map((_, i) => examples[i]), footer, quickReplies });
      notify("success", "Sent to Meta for review");
      router.push("/messages/templates");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const preview = (
    <TemplatePreview
      title="How it will look"
      template={{ id: "", name: "", language, category, status: "", body, footer, headerMedia: header === "none" ? undefined : header, buttons: quickReplies.map((text) => ({ type: "QUICK_REPLY", text })), variableKeys: [] }}
      variables={blanks.map((n, i) => ({ key: `body:${n}`, source: "text", text: examples[i] ?? "" }))}
      lead={{ fullName: "", business: brand }}
      fileName={file?.fileName}
    />
  );
  const sendButton = (className: string) => <Button type="submit" className={className} disabled={busy}>{busy && <SpinnerGap size={18} className="animate-spin" />} Send for review</Button>;

  return (
    <FormPage title="New template" description="Meta reviews every template, usually within a day. You can use it once it is approved." back={{ href: "/messages/templates", label: "Templates" }}>
      <form onSubmit={save} onChange={() => setError(undefined)} noValidate className="@container">
        <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-4">
            <FormCard title="About it">
              <div className="grid gap-4 @2xl:grid-cols-2 [&>*]:min-w-0">
                <Field label="Name" htmlFor="tf-name" required hint={metaName && metaName !== name ? `Saved as ${metaName}` : undefined}><Input id="tf-name" className="h-11" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="Website offer" /></Field>
                <Field label="Type" htmlFor="tf-cat" hint={category === "MARKETING" ? "Offers, news and anything that promotes. Costs more per message." : "About something the person asked for, such as an enquiry or a payment. Meta changes it to marketing if it promotes something."}>
                  <Select id="tf-cat" className="h-11" value={category} onChange={(e) => setCategory(e.target.value)}><option value="MARKETING">Marketing</option><option value="UTILITY">Utility</option></Select>
                </Field>
                <Field label="Brand" htmlFor="tf-brand"><Select id="tf-brand" className="h-11" value={brand} onChange={(e) => { setPicked(e.target.value); setFile(undefined); }}>{brands.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}</Select></Field>
                <Field label="Language" htmlFor="tf-lang"><Select id="tf-lang" className="h-11" value={language} onChange={(e) => setLanguage(e.target.value)}><option value="en">English</option><option value="hi">Hindi</option><option value="mr">Marathi</option><option value="gu">Gujarati</option></Select></Field>
              </div>
            </FormCard>
            <FormCard title="Message">
              <Field label="Starts with" htmlFor="tf-header"><Select id="tf-header" className="h-11" value={header} onChange={(e) => { setHeader(e.target.value as Header); setFile(undefined); }}><option value="none">Text only</option><option value="image">A photo</option><option value="video">A video</option><option value="document">A PDF</option></Select></Field>
              {header !== "none" && (
                <div className="space-y-2">
                  <FilePicker key={`${brand}-${header}`} value={file} onChange={setFile} business={brand} channel="WHATSAPP" only={header} sample onBusy={setUploading} />
                  <p className="text-sm text-muted-foreground">This is only a sample for the review. You choose the real file each time you send.</p>
                </div>
              )}
              <Field label="Message" htmlFor="tf-body" required hint="Write {{1}}, {{2}} where the name or service should go. The message cannot start or end with a blank."><Textarea id="tf-body" rows={6} maxLength={1024} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Hi {{1}}, thank you for asking about {{2}}. Our team will call you today." /></Field>
              {blanks.length > 0 && (
                <div className="grid gap-4 @2xl:grid-cols-2">
                  {blanks.map((n, i) => (
                    <Field key={n} label={`Example for {{${n}}}`} htmlFor={`tf-ex-${n}`} required><Input id={`tf-ex-${n}`} className="h-11" value={examples[i] ?? ""} placeholder={i === 0 ? "Asha" : "website development"} onChange={(e) => { const next = [...examples]; next[i] = e.target.value; setExamples(next); }} /></Field>
                  ))}
                </div>
              )}
              <Field label="Footer" htmlFor="tf-footer" hint="Keep a way to opt out in marketing messages."><Input id="tf-footer" className="h-11" value={footer} maxLength={60} onChange={(e) => setFooter(e.target.value)} /></Field>
              <Field label="Reply buttons" htmlFor="tf-replies" hint="Up to 3, separated by commas."><Input id="tf-replies" className="h-11" value={replies} onChange={(e) => setReplies(e.target.value)} placeholder="Interested, Call me" /></Field>
              {body && <div className="@4xl:hidden">{preview}</div>}
            </FormCard>
          </div>

          <aside aria-label="Preview" className="sticky top-[calc(var(--header-height)+1rem)] hidden max-h-[calc(100dvh-var(--header-height)-2rem)] space-y-4 overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xs @4xl:block">
            {preview}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="space-y-2">
              {sendButton("h-11 w-full")}
              <Button asChild variant="ghost" className="h-11 w-full"><Link href="/messages/templates">Cancel</Link></Button>
            </div>
          </aside>
        </div>

        <div className="sticky bottom-16 z-10 mt-4 space-y-3 rounded-xl border border-border bg-card p-3 shadow-md md:bottom-4 @4xl:hidden">
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex justify-end gap-2">
            <Button asChild variant="outline" className="h-11"><Link href="/messages/templates">Cancel</Link></Button>
            {sendButton("h-11")}
          </div>
        </div>
      </form>
    </FormPage>
  );
}
