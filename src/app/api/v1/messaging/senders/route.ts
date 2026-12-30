import { NextResponse } from "next/server";
import { z } from "zod";
import MessagingAccount from "@/models/MessagingAccount";
import MessagingHeartbeat from "@/models/MessagingHeartbeat";
import { ComposeError } from "@/lib/messaging/compose";
import { emailConfigured, listEmailSenders } from "@/lib/messaging/email";
import { getPhone, listPhones, subscribeWebhooks, whatsappAppSecret, whatsappToken } from "@/lib/messaging/graph";
import { messagingRoute } from "@/lib/messaging/route";
import { isDuplicate } from "@/lib/messaging/store";

export const GET = messagingRoute("messages.inbox", async (_req, person) => {
  const senders = await MessagingAccount.find({ business: { $in: person.brands }, isActive: true } as object).sort({ business: 1, channel: -1 }).lean();
  const timer = await MessagingHeartbeat.findOne({ name: "timer" }).lean();
  return NextResponse.json({
    senders,
    server: { whatsappToken: Boolean(whatsappToken()), appSecret: Boolean(whatsappAppSecret()), emailKey: emailConfigured(), timerSecret: Boolean(process.env.CRON_SECRET), timerAt: timer?.at, timerWorking: Boolean(timer && Date.now() - timer.at.getTime() < 10 * 60_000) },
  });
});

const Connect = z.discriminatedUnion("channel", [
  z.object({
    channel: z.literal("WHATSAPP"),
    business: z.enum(["tzar", "adshalaa", "crownleaf", "titepo"]),
    wabaId: z.string().regex(/^\d+$/, "The WhatsApp account id is a number"),
    phoneNumberId: z.string().regex(/^\d+$/, "Pick a number"),
  }),
  z.object({
    channel: z.literal("EMAIL"),
    business: z.enum(["tzar", "adshalaa", "crownleaf", "titepo"]),
    address: z.email("Enter a valid email address").toLowerCase(),
    displayName: z.string().trim().min(2, "Enter the sender name people will see"),
    replyTo: z.union([z.literal(""), z.email("Enter a valid reply address").toLowerCase()]).optional(),
  }),
]);

/** Connects a number or address to a brand, after checking it with Meta or Brevo. */
export const POST = messagingRoute("owner", async (req) => {
  const input = Connect.parse(await req.json());
  let details: Record<string, unknown>;

  if (input.channel === "WHATSAPP") {
    const phones = await listPhones(input.wabaId);
    if (!phones.some((p) => p.id === input.phoneNumberId)) throw new ComposeError("That number is not in this WhatsApp account");
    const phone = await getPhone(input.phoneNumberId);
    await subscribeWebhooks(input.wabaId);
    details = {
      displayName: phone.verified_name || phone.display_phone_number,
      address: phone.display_phone_number,
      phoneNumberId: phone.id,
      wabaId: input.wabaId,
      quality: phone.quality_rating,
      nameStatus: phone.name_status,
      connection: phone.status,
      messagingLimit: phone.whatsapp_business_manager_messaging_limit,
    };
  } else {
    const known = (await listEmailSenders()).find((s) => s.email.toLowerCase() === input.address);
    if (!known?.active) throw new ComposeError("Brevo has not verified this address yet. Add it under Senders in Brevo first");
    details = { displayName: input.displayName, address: input.address, replyTo: input.replyTo || undefined };
  }

  try {
    const sender = await MessagingAccount.findOneAndUpdate(
      { channel: input.channel, business: input.business },
      { $set: { ...details, isActive: true, checkedAt: new Date() }, $unset: { blockedReason: 1 } },
      { upsert: true, returnDocument: "after" }
    );
    return NextResponse.json({ sender }, { status: 201 });
  } catch (err) {
    if (isDuplicate(err)) throw new ComposeError("This number is already connected to another brand. Disconnect it there first");
    throw err;
  }
});
