import { NextResponse } from "next/server";
import MessagingUpload from "@/models/MessagingUpload";
import MessagingAccount from "@/models/MessagingAccount";
import { ComposeError } from "@/lib/messaging/compose";
import { uploadMedia } from "@/lib/messaging/graph";
import { messagingRoute } from "@/lib/messaging/route";
import { dropParts, matchesType, readUpload } from "@/lib/messaging/uploads";

export const maxDuration = 60;

/** Checks the file and hands it to Meta. ?sample=1 keeps it here for a moment, for a new template's sample. */
export const POST = messagingRoute<{ id: string }>("messages.inbox", async (req, person, { id }) => {
  const upload = await MessagingUpload.findOne({ _id: id, createdBy: person.id });
  if (!upload) throw new ComposeError("This upload is no longer open. Attach the file again");
  if (!upload.ready) {
    const file = await readUpload(upload).catch(() => null);
    if (!file) throw new ComposeError("The file did not arrive in full. Attach it again");
    if (!matchesType(file, upload.mimeType)) {
      await dropParts(upload._id);
      throw new ComposeError("This file is not what its name says. Save it again as JPG, PNG, MP4 or PDF");
    }
    const account = await MessagingAccount.findById(upload.accountId);
    const sample = new URL(req.url).searchParams.get("sample") === "1";
    if (account?.channel === "WHATSAPP" && !sample) {
      upload.metaMediaId = await uploadMedia(account.phoneNumberId!, file, upload.mimeType, upload.fileName);
      // Meta keeps it for 30 days; the record lasts a little less so nobody can send a file that is gone
      upload.expiresAt = new Date(Date.now() + 28 * 24 * 60 * 60 * 1000);
    }
    upload.ready = true;
    await upload.save();
    if (upload.metaMediaId) await dropParts(upload._id);
  }
  return NextResponse.json({ id: String(upload._id), type: upload.type, fileName: upload.fileName, size: upload.size });
});
