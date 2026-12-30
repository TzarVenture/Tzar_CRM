import { NextResponse } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import Conversation from "@/models/Conversation";
import Lead from "@/models/Lead";
import { accountFor, ComposeError, queueToContact, queueToLead } from "@/lib/messaging/compose";
import { kickOutbox } from "@/lib/messaging/outbox";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";
import { draftSchema, dueAtSchema } from "@/lib/messaging/schemas";
import { windowOpen } from "@/lib/messaging/status";
import { contactKeyFor } from "@/lib/messaging/store";

export const maxDuration = 60;

const Send = z
  .object({
    leadId: z.string().optional(),
    conversationId: z.string().optional(),
    channel: z.enum(["WHATSAPP", "EMAIL"]),
    draft: draftSchema,
    dueAt: dueAtSchema.optional(),
    /** Made once per message by the browser, so a retry or double click cannot send twice */
    requestId: z.uuid(),
  })
  .refine((v) => v.leadId || v.conversationId, "Pick who to send to");

export const POST = messagingRoute("messages.inbox", async (req, person) => {
  const input = Send.parse(await req.json());
  const valid = (id?: string) => (id && mongoose.isValidObjectId(id) ? id : undefined);
  const conversation = valid(input.conversationId) ? await Conversation.findById(input.conversationId) : null;
  const lead = await Lead.findById(valid(input.leadId) ?? conversation?.leadId);
  const business = conversation?.business ?? lead?.business;
  if (!business) throw new ComposeError("This person is no longer in the CRM");
  requireBrand(person, business);
  if (lead && lead.business !== business) throw new ComposeError("This lead belongs to another brand");

  const account = await accountFor(input.channel, business);
  const opts = { requestId: input.requestId, dueAt: input.dueAt, sender: { id: person.id, name: person.name } };
  const direct = conversation?.channel === input.channel ? conversation : null;

  if (input.channel === "WHATSAPP" && !input.draft.templateName) {
    if (input.dueAt) throw new ComposeError("A scheduled WhatsApp message must use a template");
    const key = direct?.contactKey ?? (lead ? contactKeyFor("WHATSAPP", lead) : undefined);
    const contactKey = typeof key === "string" ? key : key?.ok ? key.key : undefined;
    const open = contactKey ? await Conversation.findOne({ channel: "WHATSAPP", business, contactKey } as object).lean() : null;
    if (!windowOpen(open?.lastInboundAt)) throw new ComposeError("WhatsApp only allows a template here, because they have not written in the last 24 hours");
  }

  const message = direct
    ? await queueToContact({ key: direct.contactKey, name: direct.name, lead }, account, input.draft, opts)
    : lead
      ? await queueToLead(lead, account, input.draft, opts)
      : null;
  if (!message) throw new ComposeError("There is no contact detail for this channel");
  kickOutbox();
  return NextResponse.json({ id: String(message._id), status: message.status }, { status: 201 });
});
