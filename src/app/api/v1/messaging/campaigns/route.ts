import { NextResponse } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import Conversation from "@/models/Conversation";
import Message from "@/models/Message";
import MessageCampaign from "@/models/MessageCampaign";
import { audienceSchema, MAX_RECIPIENTS, resolveAudience } from "@/lib/messaging/audience";
import { campaignCounts } from "@/lib/messaging/campaign-counts";
import { CAMPAIGN_STATES, campaignStateFilter } from "@/lib/messaging/campaign-state";
import { accountFor, ComposeError, prepareDraft } from "@/lib/messaging/compose";
import { kickOutboxElsewhere } from "@/lib/messaging/outbox";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";
import { isDuplicate } from "@/lib/messaging/store";
import { draftSchema, dueAtSchema } from "@/lib/messaging/schemas";

export const maxDuration = 60;

export const GET = messagingRoute("messages.bulk", async (req, person) => {
  const q = new URL(req.url).searchParams;
  const page = Math.max(1, Number(q.get("page")) || 1);
  const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 25));
  const search = q.get("search")?.trim();
  const brand = q.get("brand");
  if (brand) requireBrand(person, brand);
  const filter: Record<string, unknown> = { business: brand || { $in: person.brands } };
  if (search) filter.name = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
  const waiting = await Message.distinct("campaignId", { campaignId: { $exists: true }, status: { $in: ["QUEUED", "PAUSED", "SENDING"] } } as object);
  const now = Date.now();
  const wanted = CAMPAIGN_STATES.find((s) => s === q.get("state"));
  const shown = wanted ? { ...filter, ...campaignStateFilter(wanted, waiting, now) } : filter;
  const [total, rows, perState] = await Promise.all([
    MessageCampaign.countDocuments(shown as object),
    MessageCampaign.find(shown as object).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Promise.all(CAMPAIGN_STATES.map(async (s) => [s, await MessageCampaign.countDocuments({ ...filter, ...campaignStateFilter(s, waiting, now) } as object)] as const)),
  ]);
  const counts = await campaignCounts(rows.map((r) => r._id));
  return NextResponse.json({ total, states: Object.fromEntries(perState), campaigns: rows.map((r) => ({ ...r, counts: counts.get(String(r._id)) })) });
});

const Create = z.object({
  requestId: z.uuid(),
  name: z.string().trim().min(2, "Give this bulk message a name").max(100, "The name can have up to 100 characters"),
  business: z.enum(["tzar", "adshalaa", "crownleaf", "titepo"]),
  channel: z.enum(["WHATSAPP", "EMAIL"]),
  draft: draftSchema,
  audience: audienceSchema,
  /** How many people the user saw and agreed to. If the number has moved, they are asked again. */
  expected: z.number().int().positive("Nobody matches these filters"),
  dueAt: dueAtSchema.optional(),
});

export const POST = messagingRoute("messages.bulk", async (req, person) => {
  const input = Create.parse(await req.json());
  requireBrand(person, input.business);
  const again = await MessageCampaign.findOne({ requestId: input.requestId });
  if (again) return NextResponse.json({ id: String(again._id) });

  const account = await accountFor(input.channel, input.business);
  if (input.channel === "WHATSAPP" && !input.draft.templateName) throw new ComposeError("Bulk WhatsApp messages must use an approved template");
  const render = await prepareDraft(account, input.draft, input.dueAt);
  const { people, matched, skipped } = await resolveAudience(input.channel, input.business, input.audience);
  if (matched > MAX_RECIPIENTS) throw new ComposeError(`One bulk message can reach up to ${MAX_RECIPIENTS.toLocaleString("en-IN")} leads. Narrow the filters`);
  if (!people.length) throw new ComposeError("Nobody matches these filters");
  if (people.length !== input.expected) throw new ComposeError(`The list has changed: it now has ${people.length} people. Check it and send again`);

  // Fill in every message before saving anything, so a gap in the wording stops the whole send
  const rendered = people.map((p) => ({ ...p, message: render(p.lead) }));

  const created = await MessageCampaign.create({
    name: input.name,
    business: input.business,
    channel: input.channel,
    accountId: account._id,
    title: input.draft.templateName ?? rendered[0].message.subject ?? "",
    preview: rendered[0].message.content,
    audience: {
      source: input.audience.leadIds?.length ? "PICKED" : input.audience.source,
      stages: input.audience.stages,
      from: input.audience.from ? new Date(input.audience.from) : undefined,
      to: input.audience.to ? new Date(input.audience.to) : undefined,
      picked: input.audience.leadIds?.length ?? 0,
    },
    recipientCount: people.length,
    skipped,
    // Held until every message is saved. If something fails halfway, nothing goes out.
    status: "PAUSED",
    pausedReason: "Still being prepared",
    scheduledAt: input.dueAt ?? new Date(),
    createdBy: new mongoose.Types.ObjectId(person.id),
    createdByName: person.name,
    requestId: input.requestId,
  }).catch((err) => {
    // The same request arrived twice at once. The other one is doing the work.
    if (isDuplicate(err)) return null;
    throw err;
  });
  if (!created) return NextResponse.json({ id: String((await MessageCampaign.findOne({ requestId: input.requestId }))!._id) });
  const campaign = created;

  await Conversation.bulkWrite(
    rendered.map((r) => ({
      updateOne: {
        filter: { channel: input.channel, business: input.business, contactKey: r.key },
        update: { $setOnInsert: { name: r.lead.fullName, leadId: r.lead._id } },
        upsert: true,
      },
    })) as never,
    { ordered: false }
  );
  const conversations = await Conversation.find({ channel: input.channel, business: input.business, contactKey: { $in: people.map((p) => p.key) } } as object)
    .select("contactKey")
    .lean();
  const conversationId = new Map(conversations.map((c) => [c.contactKey, c._id]));
  await Message.insertMany(
    rendered.map((r) => ({
      ...r.message,
      leadId: r.lead._id,
      channel: input.channel,
      direction: "OUTBOUND" as const,
      senderId: person.id,
      senderInfo: { name: person.name },
      isRead: true,
      status: "PAUSED" as const,
      conversationId: conversationId.get(r.key),
      accountId: account._id,
      business: input.business,
      to: r.key,
      campaignId: campaign._id,
      dedupeKey: `campaign:${campaign._id}:${r.key}`,
      dueAt: campaign.scheduledAt,
    }))
  );
  const started = await MessageCampaign.updateOne(
    { _id: campaign._id, status: "PAUSED", prepared: false },
    { $set: { status: "ACTIVE", prepared: true }, $unset: { pausedReason: 1 } }
  );
  // Someone may have cancelled it while the messages were being saved
  await Message.updateMany({ campaignId: campaign._id, status: "PAUSED" }, { $set: { status: started.matchedCount ? "QUEUED" : "CANCELLED" } });
  kickOutboxElsewhere();
  return NextResponse.json({ id: String(campaign._id) }, { status: 201 });
});
