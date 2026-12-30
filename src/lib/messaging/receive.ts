import "server-only";
import Lead, { type ILead } from "@/models/Lead";
import Message, { type MessageStatus } from "@/models/Message";
import MessagingAccount, { type IMessagingAccount } from "@/models/MessagingAccount";
import Conversation from "@/models/Conversation";
import OptOut from "@/models/OptOut";
import WhatsAppTemplate from "@/models/WhatsAppTemplate";
import { generateLeadCustomId, getAssignedBDE, getDefaultPipeline } from "@/lib/lead-utils";
import { whatsappFailure } from "./errors";
import { optOutIntent } from "./optout-words";
import { pauseCampaign } from "./outbox";
import { formatPhone, normalisePhone } from "./phone";
import { CAN_REPLACE } from "./status";
import { addOptOut, isDuplicate, openConversation, previewOf, stopFollowUps } from "./store";
import type { InboundEvent, StatusEvent, WebhookEvent } from "./webhook";

export async function handleEvents(events: WebhookEvent[]): Promise<void> {
  const accounts = new Map<string, IMessagingAccount | null>();
  const accountOf = async (phoneNumberId: string) => {
    if (!accounts.has(phoneNumberId)) accounts.set(phoneNumberId, await MessagingAccount.findOne({ phoneNumberId }));
    return accounts.get(phoneNumberId) ?? null;
  };

  for (const e of events) {
    if (e.type === "message") {
      const account = await accountOf(e.phoneNumberId);
      if (account) await receiveMessage(e, account);
      else console.warn("WhatsApp message for a number that is not connected to the CRM:", e.phoneNumberId);
    } else if (e.type === "status") {
      await applyWhatsAppStatus(e);
    } else if (e.type === "preference") {
      if (e.stop) await addOptOut("WHATSAPP", e.contactKey, "Stopped marketing messages in WhatsApp");
      else await OptOut.deleteOne({ channel: "WHATSAPP", contactKey: e.contactKey });
    } else {
      const status = e.status === "REINSTATED" || e.status === "UNARCHIVED" ? "APPROVED" : e.status;
      if (status === "FLAGGED" || status === "LOCKED") continue;
      await WhatsAppTemplate.updateOne({ metaId: e.metaId }, { $set: { status }, ...(e.reason ? {} : { $unset: { rejectedReason: 1 } }) });
      if (e.reason) await WhatsAppTemplate.updateOne({ metaId: e.metaId }, { $set: { rejectedReason: e.reason } });
    }
  }
}

/** This brand's leads with this phone number, newest first. Forms store numbers in many shapes, so compare them normalised. */
export async function findLeadsByPhone(business: string, digits: string): Promise<ILead[]> {
  const loose = digits.slice(-10).split("").join("\\D*");
  const candidates = await Lead.find({ business, phone: { $regex: `${loose}\\D*$` } } as object).sort({ status: 1, createdAt: -1 }).limit(20);
  return candidates.filter((l) => {
    const p = normalisePhone(l.phone);
    return p.ok && p.digits === digits;
  });
}

async function leadFor(e: InboundEvent, account: IMessagingAccount): Promise<ILead | null> {
  if (e.from.startsWith("uid:")) return null;
  const [known] = await findLeadsByPhone(account.business, e.from);
  if (known) return known;
  const [pipeline, assignedTo, leadCustomId] = await Promise.all([getDefaultPipeline(), getAssignedBDE(), generateLeadCustomId(account.business)]);
  return Lead.create({
    leadCustomId,
    business: account.business,
    fullName: e.name || formatPhone(e.from),
    email: "",
    phone: `+${e.from}`,
    source: "WHATSAPP_INBOUND",
    pipelineId: pipeline._id,
    stageId: "new-lead",
    assignedTo,
    status: "ACTIVE",
    slaDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
    requirementsMessage: e.text,
  });
}

async function receiveMessage(e: InboundEvent, account: IMessagingAccount): Promise<void> {
  const seen = await Message.findOne({ providerId: e.id }).select("hiddenAt").lean();
  const existing = await Conversation.findOne({ channel: "WHATSAPP", business: account.business, contactKey: e.from } as object);
  const lead = existing?.leadId ? await Lead.findById(existing.leadId) : seen ? null : await leadFor(e, account);
  const conversation = await openConversation({
    channel: "WHATSAPP",
    business: account.business,
    contactKey: e.from,
    name: lead?.fullName || e.name,
    leadId: lead?._id,
    waUserId: e.userId,
  });
  if (lead && !conversation.leadId) await Conversation.updateOne({ _id: conversation._id }, { $set: { leadId: lead._id } });

  const attachment = e.media
    ? { type: e.media.type, metaMediaId: e.media.id, mimeType: e.media.mimeType, fileName: e.media.fileName }
    : undefined;
  if (!seen) {
    try {
      await Message.create({
        leadId: lead?._id ?? conversation.leadId,
        channel: "WHATSAPP",
        direction: "INBOUND",
        senderInfo: { name: e.name || conversation.name, phoneOrEmail: e.from },
        content: e.text,
        kind: e.kind,
        attachment,
        status: "DELIVERED",
        isRead: false,
        providerId: e.id,
        conversationId: conversation._id,
        accountId: account._id,
        business: account.business,
        to: e.from,
        createdAt: e.at,
      });
      await Conversation.updateOne({ _id: conversation._id, hidden: true }, { $unset: { hidden: 1 } });
    } catch (err) {
      if (!isDuplicate(err)) throw err;
    }
  }

  // Everything below is safe to repeat, so a webhook that failed halfway is finished by Meta's retry
  await Conversation.updateOne({ _id: conversation._id }, { $max: { lastInboundAt: e.at } });
  // A repeat of a message that was since deleted here must not put its words back in the list
  if (!seen?.hiddenAt) await Conversation.updateOne(
    { _id: conversation._id, $or: [{ lastMessageAt: { $exists: false } }, { lastMessageAt: { $lte: e.at } }] },
    { $set: { lastMessageAt: e.at, lastPreview: previewOf({ content: e.text, attachment }), lastDirection: "INBOUND" } }
  );
  const intent = e.kind === "text" ? optOutIntent(e.text) : null;
  if (intent === "stop") await addOptOut("WHATSAPP", e.from, `Replied "${e.text.trim().slice(0, 40)}"`);
  if (intent === "start") await OptOut.deleteOne({ channel: "WHATSAPP", contactKey: e.from });
  // WhatsApp gives times in whole seconds, so allow for a reply in the same second
  const repliedBy = new Date(e.at.getTime() + 999);
  await stopFollowUps({ business: account.business, contactKey: e.from, channel: "WHATSAPP", createdAt: { $lte: repliedBy } }, "They replied");
  // The same person may also be in an email plan, perhaps through a second enquiry
  const theirs: unknown[] = e.from.startsWith("uid:") ? [] : (await findLeadsByPhone(account.business, e.from)).map((l) => l._id);
  if (conversation.leadId) theirs.push(conversation.leadId);
  if (theirs.length) await stopFollowUps({ leadId: { $in: theirs }, createdAt: { $lte: repliedBy } }, "They replied");
}

async function applyWhatsAppStatus(e: StatusEvent): Promise<void> {
  const failure = e.status === "FAILED" ? whatsappFailure(e.errorCode ?? 0, e.errorMessage) : undefined;
  const reason = failure && !e.errorCode ? "WhatsApp could not deliver this message" : failure?.reason;
  const ours = e.ref && /^[0-9a-f]{24}$/.test(e.ref) ? { _id: e.ref } : { providerId: e.id };
  const message = await applyStatus(ours, e.status, e.at, { providerId: e.id, errorCode: e.errorCode ? String(e.errorCode) : undefined, errorReason: reason });

  // Some refusals only show up here, minutes after the send
  if (message && failure && e.errorCode) {
    if (failure.scope === "account") {
      await MessagingAccount.updateOne({ _id: message.accountId }, { $set: { blockedReason: failure.reason } });
    }
    if (message.campaignId && (failure.scope === "account" || failure.scope === "content")) await pauseCampaign(message.campaignId, failure.reason);
  }
}

const TIME_FIELD: Partial<Record<MessageStatus, string>> = { SENT: "sentAt", DELIVERED: "deliveredAt", READ: "readAt" };

/** Moves a message forward, never back. Returns it only when something changed. */
export async function applyStatus(
  match: Record<string, unknown>,
  status: "SENT" | "DELIVERED" | "READ" | "FAILED",
  at: Date,
  extra: { providerId?: string; errorCode?: string; errorReason?: string } = {}
) {
  const set: Record<string, unknown> = { status };
  if (TIME_FIELD[status]) set[TIME_FIELD[status]!] = at;
  if (extra.providerId) set.providerId = extra.providerId;
  if (status === "FAILED") {
    set.errorCode = extra.errorCode;
    set.errorReason = extra.errorReason;
  }
  return Message.findOneAndUpdate(
    { ...match, direction: "OUTBOUND", status: { $in: CAN_REPLACE[status] } } as object,
    { $set: set, $unset: { leaseUntil: 1, ...(status === "FAILED" ? {} : { errorCode: 1, errorReason: 1 }) } },
    { returnDocument: "after" }
  );
}
