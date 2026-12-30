import { NextResponse } from "next/server";
import { z } from "zod";
import MessagingAccount from "@/models/MessagingAccount";
import Message from "@/models/Message";
import { ComposeError } from "@/lib/messaging/compose";
import { listEmailSenders } from "@/lib/messaging/email";
import { getPhone, registerPhone, subscribeWebhooks } from "@/lib/messaging/graph";
import { messagingRoute } from "@/lib/messaging/route";
import { pauseCampaign } from "@/lib/messaging/outbox";
import MessageCampaign from "@/models/MessageCampaign";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("check") }),
  z.object({ action: z.literal("register"), pin: z.string().regex(/^\d{6}$/, "The PIN has 6 digits") }),
]);

export const PATCH = messagingRoute<{ id: string }>("owner", async (req, _person, { id }) => {
  const input = Action.parse(await req.json());
  const sender = await MessagingAccount.findById(id);
  if (!sender?.isActive) throw new ComposeError("This sender no longer exists");

  if (sender.channel === "WHATSAPP") {
    if (input.action === "register") await registerPhone(sender.phoneNumberId!, input.pin);
    const phone = await getPhone(sender.phoneNumberId!);
    await subscribeWebhooks(sender.wabaId!);
    sender.set({
      displayName: phone.verified_name || sender.displayName,
      address: phone.display_phone_number,
      quality: phone.quality_rating,
      nameStatus: phone.name_status,
      connection: phone.status,
      messagingLimit: phone.whatsapp_business_manager_messaging_limit,
    });
  } else {
    const known = (await listEmailSenders()).find((s) => s.email.toLowerCase() === sender.address);
    if (!known?.active) throw new ComposeError("Brevo no longer lists this address as verified");
  }
  sender.set({ blockedReason: undefined, checkedAt: new Date() });
  await sender.save();
  return NextResponse.json({ sender });
});

/**
 * Disconnects the sender from the CRM only. Nothing changes at Meta or Brevo. The record stays, so that paused
 * bulk messages carry on if the brand is connected again. The number is released for other brands.
 */
export const DELETE = messagingRoute<{ id: string }>("owner", async (_req, _person, { id }) => {
  const sender = await MessagingAccount.findOneAndUpdate({ _id: id, isActive: true }, { $set: { isActive: false }, $unset: { phoneNumberId: 1 } });
  if (!sender) throw new ComposeError("This sender no longer exists");
  const reason = "The sender was disconnected";
  for (const c of await MessageCampaign.find({ accountId: id, status: "ACTIVE" }).select("_id")) await pauseCampaign(c._id, reason);
  await Message.updateMany({ accountId: id, status: "QUEUED" }, { $set: { status: "CANCELLED", errorReason: reason } });
  return NextResponse.json({ ok: true });
});
