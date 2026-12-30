import "server-only";
import Message from "@/models/Message";
import type { IConversation } from "@/models/Conversation";
import type { ThreadMessage } from "./types";

/** The latest messages of a conversation, oldest first. Old WhatsApp records from before the rebuild are included. */
export async function readThread(conversations: Pick<IConversation, "_id">[], leadId?: unknown): Promise<ThreadMessage[]> {
  const or: Record<string, unknown>[] = [{ conversationId: { $in: conversations.map((c) => c._id) } }];
  if (leadId) or.push({ leadId, channel: "WHATSAPP", conversationId: { $exists: false } });
  const rows = await Message.find({ $or: or, status: { $ne: "CANCELLED" } } as object).sort({ createdAt: -1 }).limit(200).lean();
  return rows.reverse().map((m) => ({
    id: String(m._id),
    channel: m.channel === "EMAIL" ? "EMAIL" : "WHATSAPP",
    direction: m.direction,
    content: m.content ?? "",
    subject: m.subject,
    status: m.status,
    errorReason: m.errorReason,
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
