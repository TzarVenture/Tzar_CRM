import { NextResponse } from "next/server";
import FollowUp from "@/models/FollowUp";
import FollowUpPlan from "@/models/FollowUpPlan";
import Message from "@/models/Message";
import { accountFor, ComposeError } from "@/lib/messaging/compose";
import { checkSteps, planSchema } from "@/lib/messaging/plan-input";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";

export const GET = messagingRoute("messages.inbox", async (_req, person) => {
  const plans = await FollowUpPlan.find({ business: { $in: person.brands } } as object).sort({ createdAt: -1 }).lean();
  // Someone is "in" a plan while it still has a message waiting for them
  const waiting = await Message.distinct("followUpId", { followUpId: { $exists: true }, status: { $in: ["QUEUED", "SENDING"] } });
  const runs = await FollowUp.aggregate<{ _id: unknown; n: number }>([
    { $match: { _id: { $in: waiting }, status: "ACTIVE" } },
    { $group: { _id: "$planId", n: { $sum: 1 } } },
  ]);
  const count = new Map(runs.map((r) => [String(r._id), r.n]));
  return NextResponse.json({ plans: plans.map((p) => ({ ...p, people: count.get(String(p._id)) ?? 0 })) });
});

export const POST = messagingRoute("messages.bulk", async (req, person) => {
  const input = planSchema.parse(await req.json());
  requireBrand(person, input.business);
  if (await FollowUpPlan.exists({ business: input.business, name: input.name } as object)) throw new ComposeError("There is already a plan with this name");
  await checkSteps(await accountFor(input.channel, input.business), input);
  const plan = await FollowUpPlan.create({ ...input, createdBy: person.id });
  return NextResponse.json({ id: String(plan._id) }, { status: 201 });
});
