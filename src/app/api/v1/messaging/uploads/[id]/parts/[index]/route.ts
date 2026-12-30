import { NextResponse } from "next/server";
import MessagingUpload, { UploadPart } from "@/models/MessagingUpload";
import { ComposeError } from "@/lib/messaging/compose";
import { messagingRoute } from "@/lib/messaging/route";
import { PART_SIZE } from "@/lib/messaging/uploads";

export const PUT = messagingRoute<{ id: string; index: string }>("messages.inbox", async (req, person, { id, index }) => {
  const upload = await MessagingUpload.findOne({ _id: id, createdBy: person.id, ready: false });
  const i = Number(index);
  if (!upload || !Number.isInteger(i) || i < 0 || i >= upload.parts) throw new ComposeError("This upload is no longer open. Attach the file again");
  const data = Buffer.from(await req.arrayBuffer());
  if (!data.length || data.length > PART_SIZE) throw new ComposeError("The file did not arrive in full");
  await UploadPart.updateOne({ uploadId: upload._id as never, index: i }, { $set: { data, expiresAt: upload.expiresAt } }, { upsert: true });
  return NextResponse.json({ ok: true });
});
