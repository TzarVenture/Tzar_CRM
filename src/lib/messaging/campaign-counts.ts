import "server-only";
import Message from "@/models/Message";

export interface CampaignCounts {
  waiting: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  unconfirmed: number;
  cancelled: number;
}

const empty = (): CampaignCounts => ({ waiting: 0, sent: 0, delivered: 0, read: 0, failed: 0, unconfirmed: 0, cancelled: 0 });

/** Counted from the messages every time. "Delivered" includes read, and "sent" includes both. */
export async function campaignCounts(ids: unknown[]): Promise<Map<string, CampaignCounts>> {
  const rows = await Message.aggregate<{ _id: { c: unknown; s: string }; n: number }>([
    { $match: { campaignId: { $in: ids } } },
    { $group: { _id: { c: "$campaignId", s: "$status" }, n: { $sum: 1 } } },
  ]);
  const map = new Map<string, CampaignCounts>(ids.map((id) => [String(id), empty()]));
  for (const { _id, n } of rows) {
    const c = map.get(String(_id.c));
    if (!c) continue;
    if (["QUEUED", "PAUSED", "SENDING"].includes(_id.s)) c.waiting += n;
    if (["SENT", "DELIVERED", "READ"].includes(_id.s)) c.sent += n;
    if (["DELIVERED", "READ"].includes(_id.s)) c.delivered += n;
    if (_id.s === "READ") c.read += n;
    if (_id.s === "FAILED") c.failed += n;
    if (_id.s === "UNCONFIRMED") c.unconfirmed += n;
    if (_id.s === "CANCELLED") c.cancelled += n;
  }
  return map;
}
