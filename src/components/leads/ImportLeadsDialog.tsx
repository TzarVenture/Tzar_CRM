"use client";

import * as React from "react";
import { FileCsv, SpinnerGap } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/form-field";
import { Notice } from "@/components/messaging/shared";
import { LEAD_BRANDS } from "./lead-view";

/** Adds leads from the CSV file that Facebook lets you download. */
export function ImportLeadsDialog({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const input = React.useRef<HTMLInputElement>(null);
  const [business, setBusiness] = React.useState("tzar");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ ok: boolean; text: string }>();

  const read = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setResult(undefined);
    try {
      const rawText = await file.text();
      const cleanedText = rawText.replace(/\0/g, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      const lines = cleanedText.split("\n").filter((l) => l.trim().length > 0);

      if (lines.length < 2) {
        throw new Error("This file has no leads in it");
      }

      // Auto-detect delimiter (Tab vs Comma)
      const delimiter = lines[0].includes("\t") ? "\t" : ",";

      const parseLine = (line: string): string[] => {
        const result: string[] = [];
        let current = "";
        let inQuotes = false;
        for (let k = 0; k < line.length; k++) {
          const char = line[k];
          if (char === '"') {
            inQuotes = !inQuotes;
          } else if (char === delimiter && !inQuotes) {
            result.push(current.trim().replace(/^"|"$/g, ""));
            current = "";
          } else {
            current += char;
          }
        }
        result.push(current.trim().replace(/^"|"$/g, ""));
        return result;
      };

      const headers = parseLine(lines[0]);
      const records: Record<string, string>[] = [];

      for (let i = 1; i < lines.length; i++) {
        const values = parseLine(lines[i]);
          const record: Record<string, string> = {};
        headers.forEach((header, index) => {
          record[header] = values[index] || "";
        });
        records.push(record);
      }

      const res = await fetch("/api/v1/meta/import-csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leads: records, business }),
      }).then((r) => r.json());
      if (!res.message) throw new Error(res.error || "The leads could not be imported");
      setResult({ ok: true, text: res.message });
      onImported();
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : "The leads could not be imported" });
    }
    setBusy(false);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="space-y-5">
        <DialogHeader>
          <DialogTitle>Import leads</DialogTitle>
          <DialogDescription>Use the CSV file you download from Facebook lead ads.</DialogDescription>
        </DialogHeader>
        <Field label="Brand" htmlFor="import-brand">
          <Select id="import-brand" value={business} onChange={(e) => setBusiness(e.target.value)}>
            {Object.entries(LEAD_BRANDS).map(([id, b]) => <option key={id} value={id}>{b.label}</option>)}
          </Select>
        </Field>
        {result && <Notice tone={result.ok ? "info" : "error"}>{result.text}</Notice>}
        <input ref={input} type="file" accept=".csv" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button onClick={() => input.current?.click()} disabled={busy}>
            {busy ? <SpinnerGap size={18} className="animate-spin" /> : <FileCsv size={18} />} {busy ? "Importing" : "Choose CSV file"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
