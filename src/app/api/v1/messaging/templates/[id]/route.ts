import { NextResponse } from "next/server";
import WhatsAppTemplate from "@/models/WhatsAppTemplate";
import MessagingAccount from "@/models/MessagingAccount";
import { ComposeError } from "@/lib/messaging/compose";
import { deleteTemplate } from "@/lib/messaging/graph";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";

/** Deletes the template at Meta as well. */
export const DELETE = messagingRoute<{ id: string }>("messages.bulk", async (_req, person, { id }) => {
  const template = await WhatsAppTemplate.findById(id);
  if (!template) throw new ComposeError("This template no longer exists");
  const accounts = await MessagingAccount.find({ wabaId: template.wabaId }).lean();
  if (!accounts.length) throw new ComposeError("This template's WhatsApp account is no longer connected");
  // Brands can share one WhatsApp account, and then they share its templates
  accounts.forEach((a) => requireBrand(person, a.business));
  await deleteTemplate(template.wabaId, template.name, template.metaId);
  await template.deleteOne();
  return NextResponse.json({ ok: true });
});
