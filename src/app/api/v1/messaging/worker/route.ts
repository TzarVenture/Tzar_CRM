import { NextResponse } from "next/server";
import MessagingHeartbeat from "@/models/MessagingHeartbeat";
import { kickOutbox, workerAuthorised } from "@/lib/messaging/outbox";
import { messagingDb } from "@/lib/messaging/store";

export const maxDuration = 60;

/**
 * Sends whatever is due. A scheduler calls this every minute or so with "Authorization: Bearer <CRON_SECRET>".
 * It is safe to call at any time and as often as you like: each message is claimed by one worker only.
 */
async function run(req: Request) {
  if (!workerAuthorised(req.headers.get("authorization"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // A long bulk message calls this address itself to carry on. Only the outside timer counts as a heartbeat.
  if (!new URL(req.url).searchParams.has("continue")) {
    await messagingDb();
    await MessagingHeartbeat.updateOne({ name: "timer" }, { $set: { at: new Date() } }, { upsert: true });
  }
  kickOutbox();
  return NextResponse.json({ ok: true }, { status: 202 });
}

export const GET = run;
export const POST = run;
