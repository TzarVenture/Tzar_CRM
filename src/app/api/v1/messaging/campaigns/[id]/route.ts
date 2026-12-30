import { NextResponse } from "next/server";
import { z } from "zod";
import Conversation from "@/models/Conversation";
import Message from "@/models/Message";
import MessageCampaign from "@/models/MessageCampaign";
import { campaignCounts } from "@/lib/messaging/campaign-counts";
import { accountFor, ComposeError } from "@/lib/messaging/compose";
import { kickOutbox, pauseCampaign } from "@/lib/messaging/outbox";
import { formatPhone } from "@/lib/messaging/phone";
import { messagingRoute, requireBrand, type Person } from "@/lib/messaging/route";

export const maxDuration = 60;

async function load(id: string, person: Person) {
  const campaign = await MessageCampaign.findById(id);
  if (!campaign) throw new ComposeError("This bulk message no longer exists");
  requireBrand(person, campaign.business);
  return campaign;
}

const GROUPS: Record<string, string[]> = {
  waiting: ["QUEUED", "PAUSED", "SENDING"],
  sent: ["SENT", "DELIVERED", "READ"],
  delivered: ["DELIVERED", "READ"],
  read: ["READ"],
  failed: ["FAILED", "UNCONFIRMED"],
  cancelled: ["CANCELLED"],
};

export const GET = messagingRoute<{ id: string }>("messages.bulk", async (req, person, { id }) => {
  const campaign = await load(id, person);
  const q = new URL(req.url).searchParams;
  const page = Math.max(1, Number(q.get("page")) || 1);
  const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 25));
  const group = GROUPS[q.get("show") ?? ""];
  const filter = { campaignId: campaign._id, ...(group ? { status: { $in: group } } : {}) };

  const base = { campaignId: campaign._id, direction: "OUTBOUND" };
  const [counts, total, rows, replied] = await Promise.all([
    campaignCounts([campaign._id]),
    Message.countDocuments(filter as object),
    Message.find(filter as object).sort({ status: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).select("to leadId status errorReason sentAt deliveredAt readAt conversationId").lean(),
    // People who wrote to us within three days of getting this message
    Message.aggregate<{ n: number }>([
      { $match: { ...base, sentAt: { $exists: true } } },
      {
        $lookup: {
          from: "messages",
          let: { c: "$conversationId", s: "$sentAt" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ["$conversationId", "$$c"] },
                    { $eq: ["$direction", "INBOUND"] },
                    { $gt: ["$createdAt", "$$s"] },
                    { $lt: ["$createdAt", { $add: ["$$s", 3 * 24 * 60 * 60 * 1000] }] },
                  ],
                },
              },
            },
            { $limit: 1 },
          ],
          as: "reply",
        },
      },
      { $match: { "reply.0": { $exists: true } } },
      { $count: "n" },
    ]),
  ]);
  const names = new Map(
    (await Conversation.find({ _id: { $in: rows.map((r) => r.conversationId) } } as object).select("name").lean()).map((c) => [String(c._id), c.name])
  );
  return NextResponse.json({
    campaign: { ...campaign.toObject(), counts: counts.get(String(campaign._id)), replied: replied[0]?.n ?? 0 },
    total,
    recipients: rows.map((r) => ({
      id: String(r._id),
      leadId: r.leadId ? String(r.leadId) : undefined,
      name: names.get(String(r.conversationId)) || "Unknown",
      contact: campaign.channel === "EMAIL" ? r.to : formatPhone(r.to ?? ""),
      status: r.status,
      reason: r.errorReason,
      at: r.readAt ?? r.deliveredAt ?? r.sentAt,
    })),
  });
});

const Action = z.object({ action: z.enum(["pause", "resume", "cancel"]) });

export const PATCH = messagingRoute<{ id: string }>("messages.bulk", async (req, person, { id }) => {
  const { action } = Action.parse(await req.json());
  const campaign = await load(id, person);
  if (campaign.status === "CANCELLED") throw new ComposeError("This bulk message was cancelled");

  if (action === "pause") {
    await pauseCampaign(campaign._id, `Paused by ${person.name}`);
  } else if (action === "cancel") {
    await MessageCampaign.updateOne({ _id: id }, { $set: { status: "CANCELLED", pausedReason: `Cancelled by ${person.name}` } });
    await Message.updateMany({ campaignId: campaign._id, status: { $in: ["QUEUED", "PAUSED"] } }, { $set: { status: "CANCELLED" } });
  } else {
    await accountFor(campaign.channel, campaign.business);
    if (!campaign.prepared) {
      throw new ComposeError("This bulk message is still being prepared. If this does not change within two minutes, cancel it and create it again. Nothing has been sent");
    }
    await MessageCampaign.updateOne({ _id: id, status: "PAUSED" }, { $set: { status: "ACTIVE" }, $unset: { pausedReason: 1 } });
    await Message.updateMany(
      { campaignId: campaign._id, status: "PAUSED" },
      { $set: { status: "QUEUED", attempts: 0, dueAt: new Date(Math.max(Date.now(), campaign.scheduledAt.getTime())) }, $unset: { errorCode: 1, errorReason: 1 } }
    );
    kickOutbox();
  }
  return NextResponse.json({ ok: true });
});
