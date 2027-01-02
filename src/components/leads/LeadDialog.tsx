"use client";

import * as React from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { LeadDetails, type LeadTab } from "./LeadDetails";
import type { LeadRow } from "./lead-view";

/** Opens a lead on top of the pipeline, so the list keeps its place, page and filters. */
export function LeadDialog({ lead, startOn, onClose, onChanged, onDeleted }: { lead: LeadRow; startOn?: LeadTab; onClose: () => void; onChanged: (lead: LeadRow) => void; onDeleted: (work: Promise<boolean>) => void }) {
  // Clicking beside the popup or pressing Esc must not throw away half-made changes
  const editing = React.useRef(false);
  const keepOpen = (e: Event) => (editing.current || document.querySelector("dialog[open]")) && e.preventDefault();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        scrollable={false}
        className="h-dvh max-h-none w-full max-w-none rounded-none border-0 sm:h-[92dvh] sm:w-[calc(100%-2rem)] sm:max-w-6xl sm:rounded-xl sm:border"
        onEscapeKeyDown={keepOpen}
        onInteractOutside={keepOpen}
        onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}
      >
        <DialogDescription className="sr-only">Details, notes, WhatsApp and email for this lead</DialogDescription>
        <LeadDetails leadId={String(lead._id)} preview={lead} startOn={startOn} titleAs={DialogTitle} inDialog onEditing={(on) => { editing.current = on; }} onChanged={onChanged} onDeleted={onDeleted} />
      </DialogContent>
    </Dialog>
  );
}
