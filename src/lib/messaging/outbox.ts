import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { after } from "next/server";
import Message, { type IMessage } from "@/models/Message";
import MessagingAccount, { type IMessagingAccount } from "@/models/MessagingAccount";
import Conversation from "@/models/Conversation";
import MessageCampaign from "@/models/MessageCampaign";
import MessagingUpload from "@/models/MessagingUpload";
import FollowUp from "@/models/FollowUp";
import Lead from "@/models/Lead";
import { GraphError, NoAnswerError, sendWhatsApp } from "./graph";
import { sendEmail, unsubscribeUrl } from "./email";
import { emailFailure, RETRY_MINUTES, whatsappFailure, type Failure } from "./errors";
import { CAN_REPLACE, windowOpen } from "./status";
import { isOptedOut, messagingDb, stopFollowUps } from "./store";
import { dropParts, readUpload } from "./uploads";

/**
 * Every outgoing message, whether typed, bulk or follow-up, is a Message record that this queue sends.
 *
 * Each record is claimed by one worker at a time. If a worker dies before contacting WhatsApp, the message goes
 * back in the queue. If it dies after, nobody can know whether the message went out, so it is marked UNCONFIRMED
 * and left for the delivery report to settle. It is never sent twice.
 */
const LEASE_MS = 120_000;
const MISSED_AFTER_MS = 24 * 60 * 60 * 1000;
const PARALLEL = 6;

// ─── Starting the worker ────────────────────────────────────────────────────

const internalKey = () =>
  createHmac("sha256", process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "").update("messaging-worker").digest("hex");

export function workerAuthorised(header: string | null): boolean {
  if (!header?.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice(7));
  const accepted = [process.env.CRON_SECRET, process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET ? internalKey() : undefined];
  return accepted.some((k) => {
    if (!k) return false;
    const expected = Buffer.from(k);
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}

/** Asks the worker address to start a round of its own. It answers straight away and carries on by itself. */
async function startWorker(): Promise<boolean> {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
  if (!base) return false;
  try {
    const res = await fetch(`${base}/api/v1/messaging/worker?continue=1`, {
      method: "POST",
      headers: { Authorization: `Bearer ${internalKey()}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("Could not start a round of messages: the worker answered", res.status);
    return res.ok;
  } catch (err) {
    console.error("Could not start a round of messages:", err);
    return false;
  }
}

/** For a request that has already used up part of its own time, such as saving a large bulk message. */
export function kickOutboxElsewhere(): void {
  after(async () => {
    if (await startWorker()) return;
    await runOutbox(5_000).catch((err) => console.error("Message queue error:", err));
  });
}

/** Sends whatever is due once the current response has gone back to the browser. */
export function kickOutbox(): void {
  after(async () => {
    try {
      await runOutbox();
    } catch (err) {
      console.error("Message queue error:", err);
    }
  });
}

/**
 * Works for up to `budgetMs`, then hands the rest to a fresh request so a large campaign is never cut off.
 * A request may run for 60 seconds, and the last send can take 30 of them.
 */
export async function runOutbox(budgetMs = 12_000): Promise<{ sent: number; more: boolean }> {
  await messagingDb();
  await recoverAbandoned();
  const stopAt = Date.now() + budgetMs;
  let handled = 0;
  const lane = async () => {
    while (Date.now() < stopAt) {
      const message = await claimNext();
      if (!message) return;
      try {
        await deliver(message);
      } catch (err) {
        // The lease expires and recoverAbandoned decides what is safe to do
        console.error(`Message ${message._id} hit an unexpected problem:`, err);
      }
      handled++;
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, lane));

  const more = Boolean(await Message.exists({ status: "QUEUED", dueAt: { $lte: new Date() } }));
  if (more) await startWorker();
  return { sent: handled, more };
}

async function recoverAbandoned() {
  const expired = { status: "SENDING" as const, leaseUntil: { $lt: new Date() } };
  await Message.updateMany(
    { ...expired, requestStartedAt: { $exists: true } },
    { $set: { status: "UNCONFIRMED", errorReason: "No answer came back, so this may or may not have been sent" }, $unset: { leaseUntil: 1 } }
  );
  await Message.updateMany({ ...expired, requestStartedAt: { $exists: false } }, { $set: { status: "QUEUED" }, $unset: { leaseUntil: 1 } });
}

const claimNext = () =>
  Message.findOneAndUpdate(
    { status: "QUEUED", dueAt: { $lte: new Date() } },
    { $set: { status: "SENDING", leaseUntil: new Date(Date.now() + LEASE_MS) }, $unset: { requestStartedAt: 1 }, $inc: { attempts: 1 } },
    { sort: { dueAt: 1 }, returnDocument: "after" }
  );

// ─── Sending one message ────────────────────────────────────────────────────

const finish = (m: IMessage, set: Record<string, unknown>) =>
  Message.updateOne({ _id: m._id, status: "SENDING" }, { $set: set, $unset: { leaseUntil: 1 } });

async function deliver(m: IMessage): Promise<void> {
  const automatic = Boolean(m.campaignId || m.followUpId);

  // The world may have changed since this was queued, so check everything again now
  if (!m.campaignId && m.attempts === 1 && m.dueAt && Date.now() - m.dueAt.getTime() > MISSED_AFTER_MS) {
    await finish(m, { status: "FAILED", errorReason: "Missed its time by more than a day, so it was not sent" });
    return;
  }
  if (await isOptedOut(m.channel as "WHATSAPP" | "EMAIL", m.to!)) {
    if (automatic || m.channel === "WHATSAPP") {
      await finish(m, { status: "CANCELLED", errorReason: "This person asked not to be messaged" });
      return;
    }
  }
  const account = await MessagingAccount.findById(m.accountId);
  if (!account?.isActive || account.blockedReason) {
    await stopForAccount(m, account?.blockedReason || "The sender is not connected");
    return;
  }
  if (m.campaignId) {
    const campaign = await MessageCampaign.findById(m.campaignId).select("status").lean();
    if (campaign?.status !== "ACTIVE") {
      await finish(m, { status: campaign?.status === "PAUSED" ? "PAUSED" : "CANCELLED" });
      return;
    }
  }
  const conversation = await Conversation.findById(m.conversationId).lean();
  if (m.followUpId) {
    const run = await FollowUp.findById(m.followUpId).lean();
    const lead = await Lead.findById(m.leadId).select("stageId status").lean();
    const replied = run && conversation?.lastInboundAt && conversation.lastInboundAt > run.createdAt;
    const closed = !lead || lead.status !== "ACTIVE" || lead.stageId === "closed-won" || lead.stageId === "closed-lost";
    if (!run || run.status !== "ACTIVE" || replied || closed) {
      const reason = replied ? "They replied" : closed ? "The lead is closed" : run?.stoppedReason || "The follow-up was stopped";
      await finish(m, { status: "CANCELLED", errorReason: reason });
      if (run) await stopFollowUps({ _id: run._id }, reason);
      return;
    }
  }
  if (m.channel === "WHATSAPP" && m.kind !== "template" && !windowOpen(conversation?.lastInboundAt)) {
    await finish(m, { status: "FAILED", errorReason: whatsappFailure(131047).reason });
    return;
  }

  let handedOver = false;
  try {
    const send = m.channel === "WHATSAPP" ? await prepareWhatsApp(m, account) : await prepareEmail(m, account, automatic, conversation?.name);
    // From here on the message may leave the building
    const started = await Message.updateOne({ _id: m._id, status: "SENDING" }, { $set: { requestStartedAt: new Date() } });
    if (!started.matchedCount) return;
    handedOver = true;
    const providerId = await send();
    await recordSent(m, providerId);
  } catch (err) {
    if (err instanceof GraphError) {
      const failure = m.channel === "WHATSAPP" ? whatsappFailure(err.code, err.detail || err.message) : emailFailure(err.httpStatus || err.code, err.message);
      await handleFailure(m, account, failure, String(err.code));
      return;
    }
    // Only a clear "no" from the service proves nothing went out. After any other problem it may have been sent.
    if (handedOver || err instanceof NoAnswerError) {
      console.error(`Message ${m._id} has an unknown result:`, err);
      await finish(m, { status: "UNCONFIRMED", errorReason: "No clear answer came back, so this may or may not have been sent" });
      return;
    }
    await handleFailure(m, account, { scope: "content", reason: err instanceof Error ? err.message : "Could not prepare the message" }, "prepare");
  }
}

async function recordSent(m: IMessage, providerId: string) {
  // A delivery report can beat us here. Keep its status and only add the id.
  await Message.updateOne({ _id: m._id }, { $set: { providerId, sentAt: new Date() }, $unset: { leaseUntil: 1, errorReason: 1, errorCode: 1 } });
  await Message.updateOne({ _id: m._id, status: { $in: CAN_REPLACE.SENT } }, { $set: { status: "SENT" } });
}

async function handleFailure(m: IMessage, account: IMessagingAccount, failure: Failure, code: string) {
  const wait = RETRY_MINUTES[m.attempts - 1];
  if (failure.scope === "retry" && wait) {
    await finish(m, { status: "QUEUED", dueAt: new Date(Date.now() + wait * 60_000), errorCode: code, errorReason: failure.reason });
    return;
  }
  if (failure.scope === "account") {
    await MessagingAccount.updateOne({ _id: account._id }, { $set: { blockedReason: failure.reason } });
    await stopForAccount(m, failure.reason, code);
    return;
  }
  if (failure.scope === "content" && m.campaignId) {
    await finish(m, { status: "PAUSED", errorCode: code, errorReason: failure.reason });
    await pauseCampaign(m.campaignId, failure.reason);
    return;
  }
  await finish(m, { status: "FAILED", errorCode: code, errorReason: failure.reason });
}

/** Bulk sends wait until the sender is fixed. Anything personal fails visibly instead of turning up days late. */
async function stopForAccount(m: IMessage, reason: string, code?: string) {
  if (m.campaignId) {
    await finish(m, { status: "PAUSED", errorReason: reason, ...(code ? { errorCode: code } : {}) });
    await pauseCampaign(m.campaignId, reason);
  } else {
    await finish(m, { status: "FAILED", errorReason: reason, ...(code ? { errorCode: code } : {}) });
  }
}

export async function pauseCampaign(id: unknown, reason: string) {
  const changed = await MessageCampaign.updateOne({ _id: id as never, status: "ACTIVE" }, { $set: { status: "PAUSED", pausedReason: reason } });
  if (changed.modifiedCount) await Message.updateMany({ campaignId: id as never, status: "QUEUED" }, { $set: { status: "PAUSED" } });
}

async function prepareWhatsApp(m: IMessage, account: IMessagingAccount): Promise<() => Promise<string>> {
  let content: Record<string, unknown>;
  if (m.kind === "template" && m.template) {
    content = {
      type: "template",
      template: { name: m.template.name, language: { code: m.template.language }, components: m.template.components },
    };
  } else if (m.attachment) {
    const { type, metaMediaId, link, fileName } = m.attachment;
    content = {
      type,
      [type]: {
        ...(metaMediaId ? { id: metaMediaId } : { link }),
        ...(m.content && type !== "audio" ? { caption: m.content } : {}),
        ...(type === "document" && fileName ? { filename: fileName } : {}),
      },
    };
  } else {
    content = { type: "text", text: { body: m.content, preview_url: true } };
  }
  return () => sendWhatsApp(account.phoneNumberId!, m.to!, String(m._id), content);
}

async function prepareEmail(m: IMessage, account: IMessagingAccount, automatic: boolean, name?: string): Promise<() => Promise<string>> {
  let attachment: { name: string; content?: string; url?: string } | undefined;
  if (m.attachment?.link) {
    attachment = { name: m.attachment.fileName || "attachment", url: m.attachment.link };
  } else if (m.attachment?.uploadId) {
    const upload = await MessagingUpload.findById(m.attachment.uploadId);
    if (!upload) throw new Error("The attached file is no longer available. Attach it again");
    attachment = { name: upload.fileName, content: (await readUpload(upload)).toString("base64") };
  }
  const uploadId = m.attachment?.uploadId;
  return async () => {
    const id = await sendEmail({
      from: { name: account.displayName, email: account.address },
      to: { name: name || undefined, email: m.to! },
      replyTo: account.replyTo,
      subject: m.subject || "",
      text: m.content || "",
      ref: String(m._id),
      attachment,
      unsubscribeUrl: automatic ? unsubscribeUrl(String(m._id)) : undefined,
    });
    // The email has gone, so trouble tidying up must not make it look unsent. Leftover files expire by themselves.
    if (uploadId) await dropIfUnused(uploadId, m).catch((err) => console.error("Could not clear a sent file:", err));
    return id;
  };
}

async function dropIfUnused(uploadId: NonNullable<NonNullable<IMessage["attachment"]>["uploadId"]>, m: IMessage) {
  const waiting = await Message.exists({
    _id: { $ne: m._id },
    "attachment.uploadId": uploadId,
    status: { $in: ["QUEUED", "PAUSED", "SENDING"] },
  });
  if (!waiting) await dropParts(uploadId);
}
