import { NextResponse } from "next/server";
import { z } from "zod";
import { audienceSchema, MAX_RECIPIENTS, resolveAudience } from "@/lib/messaging/audience";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";

const Input = z.object({ business: z.string(), channel: z.enum(["WHATSAPP", "EMAIL"]), audience: audienceSchema });

/** Counts who would receive it. Nothing is sent. */
export const POST = messagingRoute("messages.bulk", async (req, person) => {
  const { business, channel, audience } = Input.parse(await req.json());
  requireBrand(person, business);
  const r = await resolveAudience(channel, business, audience);
  return NextResponse.json({
    recipients: r.people.length,
    matched: r.matched,
    tooMany: r.matched > MAX_RECIPIENTS,
    skipped: r.skipped,
    invalidExamples: r.invalidExamples,
    sample: r.people.slice(0, 5).map((p) => ({ name: p.lead.fullName, service: p.lead.adshalaaData?.programName || p.lead.interestedServices?.[0] || "", contact: p.key })),
  });
});
