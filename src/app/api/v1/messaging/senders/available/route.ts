import { NextResponse } from "next/server";
import { emailConfigured, listEmailSenders } from "@/lib/messaging/email";
import { listPhones } from "@/lib/messaging/graph";
import { messagingRoute, problem } from "@/lib/messaging/route";

/** Numbers in a WhatsApp account, or addresses verified in Brevo, to choose from when connecting. */
export const GET = messagingRoute("owner", async (req) => {
  const params = new URL(req.url).searchParams;
  if (params.get("channel") === "EMAIL") {
    if (!emailConfigured()) return problem("The email service key (BREVO_API_KEY) is not set on the server");
    return NextResponse.json({ emails: (await listEmailSenders()).filter((s) => s.active) });
  }
  const wabaId = params.get("wabaId") || process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || "";
  if (!/^\d+$/.test(wabaId)) return problem("Enter the WhatsApp account id");
  return NextResponse.json({ wabaId, phones: await listPhones(wabaId) });
});
