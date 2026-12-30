import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import Message from "@/models/Message";
import { applyStatus } from "@/lib/messaging/receive";
import { addOptOut, DEAD_ADDRESS_REASON, messagingDb } from "@/lib/messaging/store";

interface BrevoEvent {
  event?: string;
  email?: string;
  reason?: string;
  ts_event?: number;
  "message-id"?: string;
  "X-Mailin-custom"?: string;
}

function authorised(header: string | null): boolean {
  const secret = process.env.BREVO_WEBHOOK_SECRET;
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(header.slice(7));
  return a.length === b.length && timingSafeEqual(a, b);
}

const FAILED: Record<string, string> = {
  hard_bounce: "The address does not exist or refuses mail",
  soft_bounce: "The mailbox could not take the message (full or unavailable)",
  blocked: "The email service blocked this address after earlier problems",
  invalid_email: "The email address is not valid",
  error: "The email service could not send it",
};

/** Delivery reports from Brevo. Set the webhook up with bearer-token authentication. */
export async function POST(req: Request) {
  if (!authorised(req.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response("Invalid body", { status: 400 });
  }
  try {
    await messagingDb();
    for (const e of (Array.isArray(body) ? body : [body]) as BrevoEvent[]) {
      const ref = e["X-Mailin-custom"];
      const match = ref && /^[0-9a-f]{24}$/.test(ref) ? { _id: ref } : e["message-id"] ? { providerId: e["message-id"] } : null;
      if (!match) continue;
      const at = e.ts_event ? new Date(e.ts_event * 1000) : new Date();
      const event = e.event ?? "";
      if (event === "delivered") await applyStatus(match, "DELIVERED", at);
      // Mail apps that load pictures by themselves (proxy_open) do not prove that a person read it
      else if (event === "opened" || event === "unique_opened" || event === "click") await applyStatus(match, "READ", at);
      else if (event in FAILED) await applyStatus(match, "FAILED", at, { errorCode: event, errorReason: FAILED[event] });

      if (event === "unsubscribed" || event === "spam" || event === "hard_bounce") {
        const message = await Message.findOne({ ...match, channel: "EMAIL" } as object).select("to").lean();
        const why: Record<string, string> = { unsubscribed: "Unsubscribed", spam: "Marked our email as spam", hard_bounce: DEAD_ADDRESS_REASON };
        if (message?.to) await addOptOut("EMAIL", message.to, why[event]);
      }
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Email webhook error:", err);
    return NextResponse.json({ error: "Try again" }, { status: 500 });
  }
}
