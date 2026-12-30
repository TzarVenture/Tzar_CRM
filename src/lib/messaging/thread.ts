import "server-only";
import Message from "@/models/Message";
import type { IConversation } from "@/models/Conversation";
import { retryProblem } from "./retry";
import type { ThreadMessage } from "./types";

/** The latest messages of a conversation, oldest first. Old WhatsApp records from before the rebuild are included. */
export async function readThread(conversations: Pick<IConversation, "_id">[], legacyLeadId?: unknown): Promise<ThreadMessage[]> {
  const or: Record<string, unknown>[] = [{ conversationId: { $in: conversations.map((c) => c._id) } }];
  if (legacyLeadId) or.push({ leadId: legacyLeadId, channel: "WHATSAPP", conversationId: { $exists: false } });
  const rows = await Message.find({ $or: or, status: { $ne: "CANCELLED" }, hiddenAt: { $exists: false } } as object).sort({ createdAt: -1 }).limit(200).lean();
  const problems = new Map(
    await Promise.all(rows.filter((m) => m.status === "FAILED").map(async (m) => [String(m._id), await retryProblem(m)] as const))
  );
  return rows.reverse().map((m) => ({
    id: String(m._id),
    channel: m.channel === "EMAIL" ? "EMAIL" : "WHATSAPP",
    direction: m.direction,
    content: m.content ?? "",
    subject: m.subject,
    status: m.status,
    errorReason: m.errorReason,
    retryProblem: problems.get(String(m._id)),
    sender: m.senderInfo?.name ?? "",
    at: (m.status === "QUEUED" && m.dueAt ? m.dueAt : (m.sentAt ?? m.createdAt)).toISOString(),
    scheduled: m.status === "QUEUED" && Boolean(m.dueAt && m.dueAt.getTime() > Date.now()),
    template: m.template?.name,
    origin: m.campaignId ? "bulk" : m.followUpId ? "follow-up" : undefined,
    attachment: m.attachment
      ? { type: m.attachment.type, fileName: m.attachment.fileName, link: m.attachment.link, viewable: Boolean(m.attachment.metaMediaId) }
      : undefined,
  }));
}
