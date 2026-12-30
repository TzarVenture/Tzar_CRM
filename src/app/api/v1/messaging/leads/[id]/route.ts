import { NextResponse } from "next/server";
import mongoose from "mongoose";
import Lead from "@/models/Lead";
import { ComposeError } from "@/lib/messaging/compose";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";
import { buildThreadView } from "@/lib/messaging/view";

/** The conversation with a lead, on every channel, whether or not anything has been sent yet. */
export const GET = messagingRoute<{ id: string }>("messages.inbox", async (_req, person, { id }) => {
  const lead = mongoose.isValidObjectId(id) ? await Lead.findById(id) : null;
  if (!lead) throw new ComposeError("This lead no longer exists");
  requireBrand(person, lead.business);
  return NextResponse.json(await buildThreadView({ lead, business: lead.business }));
});
