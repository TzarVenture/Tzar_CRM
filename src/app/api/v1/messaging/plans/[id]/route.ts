import { NextResponse } from "next/server";
import FollowUpPlan from "@/models/FollowUpPlan";
import { accountFor, ComposeError } from "@/lib/messaging/compose";
import { checkSteps, planSchema } from "@/lib/messaging/plan-input";
import { messagingRoute, requireBrand, type Person } from "@/lib/messaging/route";
import { stopFollowUps } from "@/lib/messaging/store";

async function load(id: string, person: Person) {
  const plan = await FollowUpPlan.findById(id);
  if (!plan) throw new ComposeError("This plan no longer exists");
  requireBrand(person, plan.business);
  return plan;
}

export const GET = messagingRoute<{ id: string }>("messages.bulk", async (_req, person, { id }) => NextResponse.json({ plan: await load(id, person) }));

/** People already in the plan keep the messages they were given when they started. */
export const PUT = messagingRoute<{ id: string }>("messages.bulk", async (req, person, { id }) => {
  const plan = await load(id, person);
  const input = planSchema.parse(await req.json());
  if (input.business !== plan.business || input.channel !== plan.channel) throw new ComposeError("The brand and channel of a plan cannot change. Create a new plan");
  if (input.isActive) await checkSteps(await accountFor(plan.channel, plan.business), input);
  plan.set(input);
  await plan.save();
  return NextResponse.json({ id });
});

export const DELETE = messagingRoute<{ id: string }>("messages.bulk", async (_req, person, { id }) => {
  const plan = await load(id, person);
  await stopFollowUps({ planId: plan._id }, "The plan was deleted");
  await plan.deleteOne();
  return NextResponse.json({ ok: true });
});
