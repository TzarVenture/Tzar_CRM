import { NextResponse } from "next/server";
import { accountFor } from "@/lib/messaging/compose";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";
import { syncTemplates } from "@/lib/messaging/template-sync";

export const POST = messagingRoute("messages.bulk", async (req, person) => {
  const { business } = (await req.json()) as { business?: string };
  requireBrand(person, business);
  const account = await accountFor("WHATSAPP", business!);
  return NextResponse.json({ count: await syncTemplates(account.wabaId!) });
});
