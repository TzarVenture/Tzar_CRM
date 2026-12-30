import "server-only";
import type { IMessage } from "@/models/Message";
import { UploadPart } from "@/models/MessagingUpload";

/** Brevo's names for an address that will never accept this email. */
const DEAD_ADDRESS = new Set(["hard_bounce", "invalid_email", "blocked"]);

/** Why a failed message cannot simply be sent again, in words for the user. */
export async function retryProblem(m: Pick<IMessage, "channel" | "errorCode" | "attachment">): Promise<string | undefined> {
  if (m.channel !== "EMAIL") return undefined;
  if (m.errorCode && DEAD_ADDRESS.has(m.errorCode)) return "Correct the email address on the lead, then write a new message";
  // An attachment is deleted once its email has gone out, even if that email bounces later
  if (m.attachment?.uploadId && !(await UploadPart.exists({ uploadId: m.attachment.uploadId as never }))) {
    return "The attached file is no longer kept here. Write a new message and attach it again";
  }
  return undefined;
}
