import { NextResponse } from "next/server";
import Conversation from "@/models/Conversation";
import Message from "@/models/Message";
import { formatPhone } from "@/lib/messaging/phone";
import { messagingRoute } from "@/lib/messaging/route";
import type { ConversationRow } from "@/lib/messaging/types";

const PAGE = 40;

/** ?channel=WHATSAPP|EMAIL &business= &filter=unread|waiting &search= &before= (ISO time of the last row, to load older ones) */
export const GET = messagingRoute("messages.inbox", async (req, person) => {
  const q = new URL(req.url).searchParams;
  const wanted = q.get("business");
  const brands = wanted ? person.brands.filter((b) => b === wanted) : person.brands;
  const channel = q.get("channel") === "EMAIL" ? "EMAIL" : "WHATSAPP";
  const filter: Record<string, unknown> = { channel, business: { $in: brands }, lastMessageAt: { $exists: true }, hidden: { $ne: true } };

  const unreadIds = () =>
    Message.distinct("conversationId", { channel, business: { $in: brands }, direction: "INBOUND", isRead: false, conversationId: { $exists: true } });
  if (q.get("filter") === "unread") filter._id = { $in: await unreadIds() };
  if (q.get("filter") === "waiting") filter.lastDirection = "INBOUND";

  const search = q.get("search")?.trim();
  if (search) {
    const safe = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const digits = search.replace(/\D/g, "");
    filter.$or = [{ name: { $regex: safe, $options: "i" } }, { contactKey: { $regex: digits.length >= 4 ? digits : safe, $options: "i" } }];
  }
  const before = q.get("before");
  if (before && !Number.isNaN(Date.parse(before))) filter.lastMessageAt = { $lt: new Date(before) };

  const rows = await Conversation.find(filter as object).sort({ lastMessageAt: -1 }).limit(PAGE + 1).lean();
  const page = rows.slice(0, PAGE);
  const [unread, unreadTotal] = await Promise.all([
    Message.aggregate<{ _id: unknown; n: number }>([
      { $match: { conversationId: { $in: page.map((r) => r._id) }, direction: "INBOUND", isRead: false } },
      { $group: { _id: "$conversationId", n: { $sum: 1 } } },
    ]),
    unreadIds().then((ids) => ids.length),
  ]);
  const count = new Map(unread.map((u) => [String(u._id), u.n]));
  const conversations: ConversationRow[] = page.map((c) => ({
    id: String(c._id),
    channel: c.channel,
    business: c.business,
    name: c.name || (c.contactKey.startsWith("uid:") ? "WhatsApp user" : c.contactKey),
    contact: c.channel === "WHATSAPP" && !c.contactKey.startsWith("uid:") ? formatPhone(c.contactKey) : c.channel === "EMAIL" ? c.contactKey : "",
    preview: c.lastPreview ?? "",
    direction: c.lastDirection,
    at: c.lastMessageAt?.toISOString(),
    unread: count.get(String(c._id)) ?? 0,
  }));
  return NextResponse.json({ conversations, more: rows.length > PAGE, unreadTotal });
});
