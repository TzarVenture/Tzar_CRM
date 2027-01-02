import "server-only";
import Conversation, { type IConversation } from "@/models/Conversation";
import Message from "@/models/Message";
import { previewOf, stopFollowUps } from "./store";

const WAITING = ["QUEUED", "PAUSED", "SENDING"];

/**
 * Empties a chat in the CRM for the whole team. Nothing changes on the customer's phone, and the records stay:
 * sending, delivery reports and the check for repeated webhooks all depend on them.
 * Messages still waiting to go out are left in view, unless the whole chat is deleted, which cancels them.
 */
export async function clearChat(c: IConversation, mode: "clear" | "delete"): Promise<void> {
  // The lead screen shows every chat with this lead on this channel as one, so they are cleared as one
  const together = c.leadId ? await Conversation.find({ leadId: c.leadId, channel: c.channel }).select("_id").lean() : [];
  const ids = [c._id, ...together.map((x) => x._id)];

  if (mode === "delete") {
    // First, so that a message arriving during this brings the chat back
    await Conversation.updateMany({ _id: { $in: ids } } as object, { $set: { hidden: true } });
    const reason = "The chat was deleted";
    const byLead = c.leadId ? [{ leadId: c.leadId }] : [];
    await stopFollowUps({ channel: c.channel, $or: [{ business: c.business, contactKey: c.contactKey }, ...byLead] }, reason);
    await Message.updateMany({ conversationId: { $in: ids }, status: { $in: ["QUEUED", "PAUSED"] } } as object, { $set: { status: "CANCELLED", errorReason: reason } });
  }

  const or: Record<string, unknown>[] = [{ conversationId: { $in: ids } }];
  if (c.leadId && c.channel === "WHATSAPP") or.push({ leadId: c.leadId, channel: "WHATSAPP", conversationId: { $exists: false } });
  const seen = await Message.find({ $or: or, hiddenAt: { $exists: false }, status: { $nin: WAITING } } as object).select("_id").lean();
  // By id, so a message that arrives a moment later is not hidden with them
  await Message.updateMany({ _id: { $in: seen.map((m) => m._id) } }, { $set: { hiddenAt: new Date(), isRead: true } });
  await refreshPreview(ids);
}

/** The list shows the newest message still in the chat. */
export async function refreshPreview(ids: unknown[]): Promise<void> {
  const one = async (id: unknown) => {
    const last = await Message.findOne({ conversationId: id as never, hiddenAt: { $exists: false }, status: { $nin: ["CANCELLED", ...WAITING] } } as object).sort({ createdAt: -1 }).lean();
    if (last) await Conversation.updateOne({ _id: id as never }, { $set: { lastPreview: previewOf(last), lastDirection: last.direction } });
    else await Conversation.updateOne({ _id: id as never }, { $set: { lastPreview: "" }, $unset: { lastDirection: 1 } });
  };
  await Promise.all([...new Map(ids.map((id) => [String(id), id])).values()].map(one));
}
