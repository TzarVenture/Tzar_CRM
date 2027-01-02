import { NextResponse } from "next/server";
import { z } from "zod";
import Message from "@/models/Message";
import { accountFor, ComposeError } from "@/lib/messaging/compose";
import { kickOutbox } from "@/lib/messaging/outbox";
import { refreshPreview } from "@/lib/messaging/remove";
import { retryProblem } from "@/lib/messaging/retry";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";
import { messagingDb } from "@/lib/messaging/store";

export const maxDuration = 60;
const Action = z.object({ action: z.enum(["cancel", "retry", "remove"]) });

export const PATCH = messagingRoute<{ id: string }>("messages.inbox", async (req, person, { id }) => {
  const { action } = Action.parse(await req.json());
  const message = await Message.findOne({ _id: id, conversationId: { $exists: true }, ...(action === "remove" ? {} : { direction: "OUTBOUND" }) });
  if (!message) throw new ComposeError("This message no longer exists");
  requireBrand(person, message.business);

  if (action === "remove") {
    if (!person.isAdmin) throw new ComposeError("Only an admin can delete messages");
    if (["QUEUED", "PAUSED", "SENDING"].includes(message.status)) throw new ComposeError("This message is still going out. Cancel it instead, or try again in a moment");
    await Message.updateOne({ _id: id }, { $set: { hiddenAt: new Date(), isRead: true } });
    await refreshPreview([message.conversationId]);
    return NextResponse.json({ ok: true });
  }

  if (action === "cancel") {
    const done = await Message.updateOne({ _id: id, status: { $in: ["QUEUED", "PAUSED"] } }, { $set: { status: "CANCELLED", errorReason: `Cancelled by ${person.name}` } });
    if (!done.modifiedCount) throw new ComposeError("Too late to cancel. It has already been sent");
  } else {
    await messagingDb();
    await accountFor(message.channel as "WHATSAPP" | "EMAIL", message.business!);
    const problem = await retryProblem(message);
    if (problem) throw new ComposeError(problem);
    // Only a clear failure can be sent again. An unconfirmed message may already be on their phone.
    const done = await Message.updateOne(
      { _id: id, status: "FAILED" },
      { $set: { status: "QUEUED", dueAt: new Date(), attempts: 0 }, $unset: { errorCode: 1, errorReason: 1, providerId: 1, requestStartedAt: 1 } }
    );
    if (!done.modifiedCount) throw new ComposeError("Only a failed message can be sent again");
    kickOutbox();
  }
  return NextResponse.json({ ok: true });
}, { checkIndexes: false });
