import "server-only";
import mongoose from "mongoose";
import Lead, { type ILead } from "@/models/Lead";
import Message, { type MessageAttachment, type MessageKind, type MessageTemplateRef } from "@/models/Message";
import MessagingAccount, { type IMessagingAccount } from "@/models/MessagingAccount";
import Conversation from "@/models/Conversation";
import FollowUp from "@/models/FollowUp";
import FollowUpPlan, { type IFollowUpPlan, type TemplateVariable } from "@/models/FollowUpPlan";
import MessagingUpload from "@/models/MessagingUpload";
import WhatsAppTemplate from "@/models/WhatsAppTemplate";
import { fillText, unknownFields, type LeadLike } from "./personalise";
import { buildTemplate, parseTemplate } from "./template";
import { contactKeyFor, isDuplicate, openConversation, previewOf, stopFollowUps, whyNotMessaged, type Channel } from "./store";
import { followUpTime } from "./timing";

/** A problem the person at the keyboard can fix. Shown to them as it is. */
export class ComposeError extends Error {}

export interface Draft {
  /** WhatsApp template */
  templateName?: string;
  templateLanguage?: string;
  variables?: TemplateVariable[];
  /** Free-form WhatsApp text or caption, or the email body */
  text?: string;
  subject?: string;
  uploadId?: string;
  fileLink?: string;
  fileType?: "image" | "video" | "document" | "audio";
}

export interface Rendered {
  kind: MessageKind;
  content: string;
  subject?: string;
  template?: MessageTemplateRef;
  attachment?: MessageAttachment;
}

export async function accountFor(channel: Channel, business: string): Promise<IMessagingAccount> {
  const account = await MessagingAccount.findOne({ channel, business } as object);
  if (!account?.isActive) {
    throw new ComposeError(channel === "WHATSAPP" ? "No WhatsApp number is connected for this brand yet" : "No email address is connected for this brand yet");
  }
  if (account.blockedReason) throw new ComposeError(`Sending is stopped: ${account.blockedReason}. Check it under Senders`);
  return account;
}

/** Loads what a draft refers to once, and returns a function that fills it in for each person. */
export async function prepareDraft(account: IMessagingAccount, draft: Draft, dueAt?: Date): Promise<(lead: LeadLike) => Rendered> {
  const attachment = await resolveFile(account, draft, dueAt);

  if (account.channel === "EMAIL") {
    const subject = draft.subject?.trim();
    const body = draft.text?.trim();
    if (!subject) throw new ComposeError("Add a subject");
    if (!body) throw new ComposeError("Write the message");
    const wrong = unknownFields(`${subject} ${body}`);
    if (wrong.length) throw new ComposeError(`{{${wrong[0]}}} is not a detail the CRM can fill in`);
    return (lead) => ({ kind: "email", subject: fillText(subject, lead), content: fillText(body, lead), attachment });
  }

  if (draft.templateName) {
    const t = await WhatsAppTemplate.findOne({ wabaId: account.wabaId, name: draft.templateName, language: draft.templateLanguage }).lean();
    if (!t) throw new ComposeError("This template no longer exists. Pick another one");
    if (t.status !== "APPROVED") throw new ComposeError("This template is not approved by Meta");
    const parsed = parseTemplate(t.components);
    return (lead) => {
      const built = buildTemplate(parsed, draft.variables ?? [], lead, attachment);
      if (!built.ok) throw new ComposeError(built.reason);
      return {
        kind: "template",
        content: built.preview,
        template: { name: t.name, language: t.language, category: t.category, components: built.components },
        attachment: parsed.headerMedia ? attachment : undefined,
      };
    };
  }

  const text = draft.text?.trim() ?? "";
  if (!text && !attachment) throw new ComposeError("Write a message or attach a file");
  if (text.length > (attachment ? 1024 : 4096)) throw new ComposeError(attachment ? "A caption can have up to 1,024 characters" : "A message can have up to 4,096 characters");
  return () => ({ kind: attachment?.type ?? "text", content: text, attachment });
}

async function resolveFile(account: IMessagingAccount, draft: Draft, dueAt = new Date()): Promise<MessageAttachment | undefined> {
  if (draft.uploadId) {
    const upload = mongoose.isValidObjectId(draft.uploadId) ? await MessagingUpload.findById(draft.uploadId).lean() : null;
    if (!upload?.ready || String(upload.accountId) !== String(account._id)) throw new ComposeError("The file is no longer available. Attach it again");
    if (dueAt >= upload.expiresAt) {
      throw new ComposeError(account.channel === "WHATSAPP" ? "An attached file can be scheduled up to 28 days ahead. Pick an earlier time or use a file link" : "An email with an attached file can be scheduled up to 2 days ahead. Pick an earlier time or use a file link");
    }
    return {
      type: upload.type,
      fileName: upload.fileName,
      mimeType: upload.mimeType,
      size: upload.size,
      ...(upload.metaMediaId ? { metaMediaId: upload.metaMediaId } : { uploadId: upload._id as mongoose.Types.ObjectId }),
    };
  }
  if (draft.fileLink) {
    let url: URL;
    try {
      url = new URL(draft.fileLink);
    } catch {
      throw new ComposeError("The file link is not a valid web address");
    }
    if (url.protocol !== "https:") throw new ComposeError("The file link must start with https://");
    const fileName = decodeURIComponent(url.pathname.split("/").pop() || "") || "file";
    return { type: draft.fileType ?? "document", link: url.toString(), fileName };
  }
  return undefined;
}

export interface Sender {
  id?: string;
  name: string;
}

/** Queues one message to one lead. Returns the message, or the one already queued for the same request. */
export async function queueToLead(lead: ILead, account: IMessagingAccount, draft: Draft, opts: { requestId: string; dueAt?: Date; sender: Sender }) {
  const contact = contactKeyFor(account.channel, lead);
  if (!contact.ok) throw new ComposeError(contact.reason);
  return queueToContact({ key: contact.key, name: lead.fullName, lead }, account, draft, opts);
}

export async function queueToContact(
  contact: { key: string; name: string; lead?: ILead | null },
  account: IMessagingAccount,
  draft: Draft,
  opts: { requestId: string; dueAt?: Date; sender: Sender }
) {
  const stopped = await whyNotMessaged(account.channel, contact.key);
  if (stopped === "dead-address") throw new ComposeError("This email address does not work. Correct it on the lead first");
  // Someone who left the mailing list can still get a personal answer by email
  if (stopped && account.channel === "WHATSAPP") throw new ComposeError("This person asked not to be messaged");
  const render = await prepareDraft(account, draft, opts.dueAt);
  const rendered = render(contact.lead ?? { fullName: contact.name, business: account.business });
  const conversation = await openConversation({
    channel: account.channel,
    business: account.business,
    contactKey: contact.key,
    name: contact.name,
    leadId: contact.lead?._id,
  });
  const later = opts.dueAt && opts.dueAt.getTime() > Date.now();
  const dedupeKey = `send:${opts.requestId}`;
  try {
    const message = await Message.create({
      ...rendered,
      leadId: contact.lead?._id,
      channel: account.channel,
      direction: "OUTBOUND",
      senderId: opts.sender.id,
      senderInfo: { name: opts.sender.name },
      isRead: true,
      status: "QUEUED",
      conversationId: conversation._id,
      accountId: account._id,
      business: account.business,
      to: contact.key,
      dedupeKey,
      dueAt: later ? opts.dueAt : new Date(),
    });
    if (!later) {
      await Conversation.updateOne(
        { _id: conversation._id },
        { $set: { lastMessageAt: new Date(), lastPreview: previewOf(message), lastDirection: "OUTBOUND" }, $unset: { hidden: 1 } }
      );
    }
    return message;
  } catch (err) {
    if (isDuplicate(err)) return (await Message.findOne({ dedupeKey }))!;
    throw err;
  }
}

// ─── Follow-up plans ────────────────────────────────────────────────────────

export async function startFollowUp(plan: IFollowUpPlan, lead: ILead, sender: Sender): Promise<"started" | "already"> {
  if (!plan.isActive) throw new ComposeError("This follow-up plan is switched off");
  if (lead.business !== plan.business) throw new ComposeError("This plan belongs to another brand");
  if (lead.status !== "ACTIVE" || lead.stageId === "closed-won" || lead.stageId === "closed-lost") throw new ComposeError("This lead is closed");
  const account = await accountFor(plan.channel, plan.business);
  const contact = contactKeyFor(plan.channel, lead);
  if (!contact.ok) throw new ComposeError(contact.reason);
  const stopped = await whyNotMessaged(plan.channel, contact.key);
  if (stopped) throw new ComposeError(stopped === "dead-address" ? "This email address does not work. Correct it on the lead first" : "This person asked not to be messaged");

  // Fill in every step first: if one cannot be built, nothing is queued
  const start = new Date();
  const steps = await Promise.all(
    plan.steps.map(async (s) => {
      const render = await prepareDraft(account, {
        templateName: s.templateName,
        templateLanguage: s.templateLanguage,
        variables: s.variables,
        subject: s.subject,
        text: s.body,
        fileLink: s.fileLink,
        fileType: s.fileType,
      });
      return { rendered: render(lead), dueAt: followUpTime(start, s.afterHours) };
    })
  );
  const conversation = await openConversation({ channel: plan.channel, business: plan.business, contactKey: contact.key, name: lead.fullName, leadId: lead._id });

  const create = () =>
    FollowUp.create({
      planId: plan._id,
      planName: plan.name,
      leadId: lead._id,
      leadName: lead.fullName,
      business: plan.business,
      channel: plan.channel,
      contactKey: contact.key,
      startedBy: sender.name,
    });
  let run;
  try {
    run = await create();
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    if (!(await closeFinishedRun(plan._id, contact.key))) return "already";
    try {
      run = await create();
    } catch (again) {
      if (isDuplicate(again)) return "already";
      throw again;
    }
  }
  const saved = Message.insertMany(
    steps.map((s, i) => ({
      ...s.rendered,
      leadId: lead._id,
      channel: plan.channel,
      direction: "OUTBOUND" as const,
      senderId: sender.id,
      senderInfo: { name: sender.name },
      isRead: true,
      status: "QUEUED" as const,
      conversationId: conversation._id,
      accountId: account._id,
      business: plan.business,
      to: contact.key,
      followUpId: run._id,
      dedupeKey: `followup:${run._id}:${i}`,
      dueAt: s.dueAt,
    }))
  );
  try {
    await saved;
  } catch (err) {
    await stopFollowUps({ _id: run._id }, "The messages could not be saved");
    throw err;
  }
  return "started";
}

/** A run whose messages have all gone out no longer counts, so a new enquiry can start the plan afresh. */
async function closeFinishedRun(planId: unknown, contactKey: string): Promise<boolean> {
  const old = await FollowUp.findOne({ planId, contactKey, status: "ACTIVE" } as object).lean();
  if (!old) return true;
  // A run this new may still be saving its messages
  if (Date.now() - old.createdAt.getTime() < 2 * 60_000) return false;
  if (await Message.exists({ followUpId: old._id, status: { $in: ["QUEUED", "PAUSED", "SENDING"] } })) return false;
  await FollowUp.updateOne({ _id: old._id }, { $set: { status: "STOPPED", stoppedReason: "All messages sent" } });
  return true;
}

/** Called for each new lead from a website form. Never lets a messaging problem affect the lead itself. */
export async function autoStartFollowUps(leadId: unknown): Promise<void> {
  const lead = await Lead.findById(leadId as never);
  if (!lead || !lead.source.startsWith("WEBSITE_")) return;
  const plans = await FollowUpPlan.find({ business: lead.business, autoStart: true, isActive: true } as object);
  for (const plan of plans) {
    try {
      await startFollowUp(plan, lead, { name: "Automatic follow-up" });
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Unknown problem";
      if (!(err instanceof ComposeError)) console.error("Automatic follow-up failed:", err);
      await Message.create({
        leadId: lead._id,
        channel: "SYSTEM_NOTE",
        direction: "INBOUND",
        content: `The follow-up plan "${plan.name}" did not start: ${reason}`,
        status: "DELIVERED",
      });
    }
  }
}
