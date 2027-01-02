import { NextResponse } from "next/server";
import { after } from "next/server";
import { z } from "zod";
import Conversation from "@/models/Conversation";
import Lead from "@/models/Lead";
import Message from "@/models/Message";
import MessagingAccount from "@/models/MessagingAccount";
import OptOut from "@/models/OptOut";
import { addNote } from "@/lib/lead-detail";
import { ComposeError } from "@/lib/messaging/compose";
import { clearChat } from "@/lib/messaging/remove";
import { markRead } from "@/lib/messaging/graph";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";
import { addOptOut, contactKeyFor, messagingDb, type Channel } from "@/lib/messaging/store";
import { buildThreadView } from "@/lib/messaging/view";

async function load(id: string, brands: Parameters<typeof requireBrand>[0]) {
  const conversation = await Conversation.findById(id);
  if (!conversation) throw new ComposeError("This conversation no longer exists");
  requireBrand(brands, conversation.business);
  return conversation;
}

export const GET = messagingRoute<{ id: string }>("messages.inbox", async (_req, person, { id }) => {
  const conversation = await load(id, person);
  const lead = conversation.leadId ? await Lead.findById(conversation.leadId) : null;
  return NextResponse.json({ ...(await buildThreadView({ lead, conversation, business: conversation.business, channel: conversation.channel })), canRemove: person.isAdmin });
});

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read") }),
  z.object({ action: z.literal("opt-out") }),
  z.object({ action: z.enum(["clear", "delete"]) }),
  z.object({ action: z.literal("opt-in"), channel: z.enum(["WHATSAPP", "EMAIL"]) }),
]);

export const PATCH = messagingRoute<{ id: string }>("messages.inbox", async (req, person, { id }) => {
  const input = Action.parse(await req.json());
  const { action } = input;
  const c = await load(id, person);
  if (input.action === "clear" || input.action === "delete") {
    if (!person.isAdmin) throw new ComposeError("Only an admin can clear or delete a chat");
    await clearChat(c, input.action);
    if (c.leadId) {
      const chat = c.channel === "EMAIL" ? "email history" : "WhatsApp chat";
      await addNote(c.leadId, `${input.action === "clear" ? "Cleared" : "Deleted"} the ${chat} in the CRM.`, { id: person.id, name: person.name, isAdmin: true });
    }
    return NextResponse.json({ ok: true });
  }
  // Stopping covers WhatsApp and email, so work out the address on each
  const lead = action !== "read" && c.leadId ? await Lead.findById(c.leadId) : null;
  const keyOn = (channel: Channel) => {
    if (channel === c.channel) return c.contactKey;
    const contact = lead && contactKeyFor(channel, lead);
    return contact?.ok ? contact.key : undefined;
  };
  if (action === "opt-out") {
    await messagingDb();
    for (const channel of ["WHATSAPP", "EMAIL"] as const) {
      const key = keyOn(channel);
      if (key) await addOptOut(channel, key, `Added by ${person.name}`);
    }
  }
  if (input.action === "opt-in") {
    const key = keyOn(input.channel);
    if (!key) throw new ComposeError("This person has no contact details on that channel");
    await OptOut.deleteOne({ channel: input.channel, contactKey: key });
  }
  if (action === "read") {
    const last = await Message.findOne({ conversationId: c._id, direction: "INBOUND", isRead: false }).sort({ createdAt: -1 }).lean();
    if (last) {
      await Message.updateMany({ conversationId: c._id, direction: "INBOUND", isRead: false }, { $set: { isRead: true } });
      // Blue ticks for the customer. Marking the newest message covers the earlier ones.
      if (c.channel === "WHATSAPP" && last.providerId) {
        after(async () => {
          const account = await MessagingAccount.findById(last.accountId).lean();
          if (account?.phoneNumberId) await markRead(account.phoneNumberId, last.providerId!).catch(() => undefined);
        });
      }
    }
  }
  return NextResponse.json({ ok: true });
}, { checkIndexes: false });
