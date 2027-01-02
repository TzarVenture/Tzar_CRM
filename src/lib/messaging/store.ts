import "server-only";
import type mongoose from "mongoose";
import dbConnect from "@/lib/db";
import Message from "@/models/Message";
import MessagingAccount from "@/models/MessagingAccount";
import Conversation, { type IConversation } from "@/models/Conversation";
import MessageCampaign from "@/models/MessageCampaign";
import FollowUp from "@/models/FollowUp";
import OptOut from "@/models/OptOut";
import MessagingUpload, { UploadPart } from "@/models/MessagingUpload";
import WhatsAppTemplate from "@/models/WhatsAppTemplate";
import type { ILead } from "@/models/Lead";
import { normaliseEmail, normalisePhone } from "./phone";

export type Channel = "WHATSAPP" | "EMAIL";

let ready: Promise<unknown> | null = null;

/**
 * Connects, and makes sure the unique indexes exist before anything is sent or received. They are what stops a
 * repeated webhook or a double click from creating a second message.
 */
export async function messagingDb(): Promise<void> {
  await dbConnect();
  ready ??= Promise.all(
    [Message, MessagingAccount, Conversation, MessageCampaign, FollowUp, OptOut, MessagingUpload, UploadPart, WhatsAppTemplate].map((m) =>
      (m as mongoose.Model<unknown>).createIndexes()
    )
  ).catch((err) => {
    ready = null;
    throw err;
  });
  await ready;
}

export const isDuplicate = (err: unknown) => (err as { code?: number })?.code === 11000;

/** Where a lead can be reached on a channel, or why not. */
export function contactKeyFor(channel: Channel, lead: Pick<ILead, "phone" | "email">): { ok: true; key: string } | { ok: false; reason: string } {
  if (channel === "EMAIL") {
    const email = normaliseEmail(lead.email);
    return email ? { ok: true, key: email } : { ok: false, reason: "No usable email address" };
  }
  const phone = normalisePhone(lead.phone);
  return phone.ok ? { ok: true, key: phone.digits } : { ok: false, reason: phone.reason };
}

export async function openConversation(input: {
  channel: Channel;
  business: string;
  contactKey: string;
  name?: string;
  leadId?: unknown;
  waUserId?: string;
}): Promise<IConversation> {
  const { channel, business, contactKey, name, leadId, waUserId } = input;
  const run = () =>
    Conversation.findOneAndUpdate(
      { channel, business, contactKey } as object,
      {
        $setOnInsert: { name: name ?? "", ...(leadId ? { leadId } : {}) },
        ...(waUserId ? { $set: { waUserId } } : {}),
      },
      { upsert: true, returnDocument: "after" }
    );
  let conversation: IConversation;
  try {
    conversation = (await run()) as IConversation;
  } catch (err) {
    // Two requests created it at the same moment: the second one simply reads it
    if (!isDuplicate(err)) throw err;
    conversation = (await run()) as IConversation;
  }
  // They wrote before they were a lead, or their lead was deleted and added again
  if (leadId && !conversation.leadId) {
    const linked = await Conversation.findOneAndUpdate({ _id: conversation._id, leadId: { $exists: false } }, { $set: { leadId } } as object, { returnDocument: "after" });
    if (linked) conversation = linked;
  }
  return conversation;
}

export async function isOptedOut(channel: Channel, contactKey: string): Promise<boolean> {
  return Boolean(await OptOut.exists({ channel, contactKey }));
}

/** Saved as the reason when mail to an address came back for good. Nobody asked for anything in that case. */
export const DEAD_ADDRESS_REASON = "Address does not work";

export async function whyNotMessaged(channel: Channel, contactKey: string): Promise<"asked" | "dead-address" | null> {
  const row = await OptOut.findOne({ channel, contactKey }).select("reason").lean();
  if (!row) return null;
  return row.reason === DEAD_ADDRESS_REASON ? "dead-address" : "asked";
}

export async function addOptOut(channel: Channel, contactKey: string, reason: string): Promise<void> {
  await OptOut.updateOne({ channel, contactKey }, { $setOnInsert: { reason } }, { upsert: true });
  await stopFollowUps({ channel, contactKey }, reason === DEAD_ADDRESS_REASON ? reason : "Asked not to be messaged");
}

/** Ends follow-up plans and cancels the messages still waiting. */
export async function stopFollowUps(match: Record<string, unknown>, reason: string): Promise<number> {
  const active = await FollowUp.find({ ...match, status: "ACTIVE" } as object).select("_id").lean();
  if (!active.length) return 0;
  const ids = active.map((f) => f._id);
  await FollowUp.updateMany({ _id: { $in: ids } }, { $set: { status: "STOPPED", stoppedReason: reason } });
  await Message.updateMany(
    { followUpId: { $in: ids }, status: { $in: ["QUEUED", "PAUSED"] } },
    { $set: { status: "CANCELLED", errorReason: reason } }
  );
  return ids.length;
}

export function previewOf(m: { content?: string; attachment?: { type: string; fileName?: string } | null; subject?: string }): string {
  const text = (m.subject || m.content || "").replace(/\s+/g, " ").trim();
  if (text) return text.slice(0, 140);
  const names: Record<string, string> = { image: "Photo", video: "Video", audio: "Voice message", document: m.attachment?.fileName || "Document" };
  return m.attachment ? names[m.attachment.type] ?? "File" : "Message";
}

/**
 * Tidies up after leads are deleted. Nothing more goes out to them and their notes go, but real messages stay:
 * unsubscribe links in delivered emails and the results of bulk messages depend on them.
 */
export async function forgetLeads(ids: unknown[]): Promise<void> {
  const leadId = { $in: ids as never[] };
  const reason = "The lead was deleted";
  await Promise.all([
    stopFollowUps({ leadId }, reason),
    Message.updateMany({ leadId, status: { $in: ["QUEUED", "PAUSED"] } }, { $set: { status: "CANCELLED", errorReason: reason } }),
    Conversation.updateMany({ leadId }, { $unset: { leadId: 1 } }),
    Message.deleteMany({ leadId, conversationId: { $exists: false } }),
  ]);
}
