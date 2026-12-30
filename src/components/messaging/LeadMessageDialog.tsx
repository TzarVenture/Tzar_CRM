"use client";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ConversationPanel } from "./ConversationPanel";

/** Opens the conversation with a lead on top of whatever screen you are on. */
export function LeadMessageDialog({ leadId, name, startWith, onClose }: { leadId: string; name: string; startWith?: "WHATSAPP" | "EMAIL"; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent scrollable={false} className="h-[92dvh] max-w-3xl [&>button]:top-5 [&_header]:pr-12">
        <DialogTitle className="sr-only">Conversation with {name}</DialogTitle>
        <DialogDescription className="sr-only">Read and send WhatsApp and email messages</DialogDescription>
        <ConversationPanel source={{ leadId }} startWith={startWith} showLeadLink={false} />
      </DialogContent>
    </Dialog>
  );
}
