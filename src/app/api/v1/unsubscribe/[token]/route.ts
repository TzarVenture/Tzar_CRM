import Message from "@/models/Message";
import { readUnsubscribeToken } from "@/lib/messaging/email";
import { addOptOut, messagingDb } from "@/lib/messaging/store";

/** One-click unsubscribe, used by the page below and by the button in Gmail and other mail apps. */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const id = readUnsubscribeToken((await params).token);
  if (!id) return Response.json({ error: "This link is not valid" }, { status: 400 });
  await messagingDb();
  const message = await Message.findById(id).select("to channel").lean();
  if (!message?.to || message.channel !== "EMAIL") return Response.json({ error: "This link is not valid" }, { status: 400 });
  await addOptOut("EMAIL", message.to, "Used the unsubscribe link");
  return Response.json({ ok: true });
}
