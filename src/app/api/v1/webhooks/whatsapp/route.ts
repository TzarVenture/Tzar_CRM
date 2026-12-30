import { NextResponse } from "next/server";
import { verifyMetaSignature } from "@/lib/meta-signature";
import { whatsappAppSecret } from "@/lib/messaging/graph";
import { handleEvents } from "@/lib/messaging/receive";
import { messagingDb } from "@/lib/messaging/store";
import { readWebhook } from "@/lib/messaging/webhook";

export const maxDuration = 60;

/** Meta's one-time check when the webhook address is saved. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  const token = q.get("hub.verify_token");
  if (q.get("hub.mode") === "subscribe" && expected && token === expected) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

/** Incoming messages, delivery reports and template decisions. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), whatsappAppSecret())) {
    return new Response("Invalid signature", { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Invalid body", { status: 400 });
  }
  try {
    await messagingDb();
    await handleEvents(readWebhook(body));
    return NextResponse.json({ ok: true });
  } catch (err) {
    // Anything but a 200 makes Meta send it again later, and handling an event twice is safe
    console.error("WhatsApp webhook error:", err);
    return NextResponse.json({ error: "Try again" }, { status: 500 });
  }
}
