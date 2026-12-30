import { NextResponse } from "next/server";
import FollowUp from "@/models/FollowUp";
import { ComposeError } from "@/lib/messaging/compose";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";
import { stopFollowUps } from "@/lib/messaging/store";

export const DELETE = messagingRoute<{ id: string }>("messages.inbox", async (_req, person, { id }) => {
  const run = await FollowUp.findById(id);
  if (!run) throw new ComposeError("This follow-up no longer exists");
  requireBrand(person, run.business);
  await stopFollowUps({ _id: run._id }, `Stopped by ${person.name}`);
  return NextResponse.json({ ok: true });
});
