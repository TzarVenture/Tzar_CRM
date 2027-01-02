import { NextResponse } from "next/server";
import { z } from "zod";
import Conversation from "@/models/Conversation";
import FollowUpPlan from "@/models/FollowUpPlan";
import FollowUp from "@/models/FollowUp";
import Lead from "@/models/Lead";
import Message from "@/models/Message";
import { ComposeError, startFollowUp } from "@/lib/messaging/compose";
import { kickOutbox } from "@/lib/messaging/outbox";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";

export const maxDuration = 60;

/** Everything waiting to go out to one person: follow-up steps and single scheduled messages, soonest first. */
export const GET = messagingRoute("messages.inbox", async (_req, person) => {
  const waiting = { business: { $in: person.brands }, status: "QUEUED", campaignId: { $exists: false }, conversationId: { $exists: true } } as object;
  const [total, rows] = await Promise.all([Message.countDocuments(waiting), Message.find(waiting).sort({ dueAt: 1 }).limit(200).lean()]);
  const [names, runs] = await Promise.all([
    Conversation.find({ _id: { $in: rows.map((r) => r.conversationId) } } as object).select("name").lean(),
    FollowUp.find({ _id: { $in: rows.map((r) => r.followUpId).filter(Boolean) } } as object).select("planName").lean(),
  ]);
  const name = new Map(names.map((c) => [String(c._id), c.name]));
  const plan = new Map(runs.map((r) => [String(r._id), r.planName]));
  return NextResponse.json({
    total,
    upcoming: rows.map((m) => ({
      id: String(m._id),
      leadId: m.leadId ? String(m.leadId) : undefined,
      name: name.get(String(m.conversationId)) || "Unknown",
      business: m.business,
      channel: m.channel,
      text: m.subject || m.content,
      plan: m.followUpId ? plan.get(String(m.followUpId)) : undefined,
      followUpId: m.followUpId ? String(m.followUpId) : undefined,
      dueAt: m.dueAt,
    })),
  });
});

const Start = z.object({ planId: z.string(), leadIds: z.array(z.string()).min(1).max(200) });

export const POST = messagingRoute("messages.inbox", async (req, person) => {
  const { planId, leadIds } = Start.parse(await req.json());
  const plan = await FollowUpPlan.findById(planId);
  if (!plan) throw new ComposeError("This plan no longer exists");
  requireBrand(person, plan.business);
  const leads = await Lead.find({ _id: { $in: leadIds } });
  let started = 0;
  let already = 0;
  const problems: { name: string; reason: string }[] = [];
  for (const lead of leads) {
    try {
      const result = await startFollowUp(plan, lead, { id: person.id, name: person.name });
      if (result === "started") started++;
      else already++;
    } catch (err) {
      if (!(err instanceof ComposeError)) throw err;
      problems.push({ name: lead.fullName, reason: err.message });
    }
  }
  if (started) kickOutbox();
  if (leads.length === 1 && problems.length) throw new ComposeError(problems[0].reason);
  if (leads.length === 1 && already) throw new ComposeError("They are already in this plan");
  return NextResponse.json({ started, already, problems });
});
