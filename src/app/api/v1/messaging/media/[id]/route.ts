import Message from "@/models/Message";
import MessagingAccount from "@/models/MessagingAccount";
import { GraphError, NoAnswerError, openMedia } from "@/lib/messaging/graph";
import { messagingRoute, problem, requireBrand } from "@/lib/messaging/route";

export const maxDuration = 60;

/** Only these are shown inside the page. Anything else is downloaded, so a file from a stranger cannot run here. */
const INLINE = new Set(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/3gpp", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/amr", "application/pdf"]);

/** The photo, video or document of one message. Looked up by message, so access follows the conversation's brand. */
export const GET = messagingRoute<{ id: string }>("messages.inbox", async (req, person, { id }) => {
  const message = await Message.findById(id).select("attachment business accountId hiddenAt").lean();
  if (!message?.attachment?.metaMediaId || message.hiddenAt) return problem("This file is not available", 404);
  requireBrand(person, message.business);
  const account = await MessagingAccount.findById(message.accountId).select("phoneNumberId").lean();
  let file: Response;
  try {
    file = await openMedia(message.attachment.metaMediaId, account?.phoneNumberId, req.headers.get("range"));
  } catch (err) {
    if (err instanceof NoAnswerError) throw err;
    if (err instanceof GraphError) return problem("WhatsApp no longer has this file", 404);
    throw err;
  }
  if (!file.ok || !file.body) return problem("WhatsApp no longer has this file", 404);
  const type = (message.attachment.mimeType || file.headers.get("content-type") || "").split(";")[0].trim();
  const inline = INLINE.has(type);
  const name = encodeURIComponent(message.attachment.fileName || "file");
  const headers: Record<string, string> = {
    "Content-Type": inline ? type : "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
    "Cache-Control": "private, max-age=604800, immutable",
    "X-Content-Type-Options": "nosniff",
  };
  const length = file.headers.get("content-length");
  if (length) headers["Content-Length"] = length;
  // Lets a video start and seek without downloading all of it first
  const part = file.status === 206 ? file.headers.get("content-range") : null;
  if (part) headers["Content-Range"] = part;
  headers["Accept-Ranges"] = "bytes";
  return new Response(file.body, { status: part ? 206 : 200, headers });
});
