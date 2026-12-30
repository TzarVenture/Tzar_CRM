import { NextResponse } from "next/server";
import OptOut from "@/models/OptOut";
import { formatPhone } from "@/lib/messaging/phone";
import { messagingRoute } from "@/lib/messaging/route";

export const GET = messagingRoute("owner", async () => {
  const rows = await OptOut.find().sort({ createdAt: -1 }).limit(200).lean();
  return NextResponse.json({
    total: await OptOut.countDocuments(),
    optOuts: rows.map((o) => ({ id: String(o._id), channel: o.channel, contact: o.channel === "EMAIL" || o.contactKey.startsWith("uid:") ? o.contactKey : formatPhone(o.contactKey), reason: o.reason, at: o.createdAt })),
  });
});
