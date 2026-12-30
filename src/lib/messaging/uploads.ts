import "server-only";
import MessagingUpload, { UploadPart, type IMessagingUpload } from "@/models/MessagingUpload";

export const PART_SIZE = 3 * 1024 * 1024;

export async function readUpload(upload: Pick<IMessagingUpload, "_id" | "parts" | "size">): Promise<Buffer> {
  const parts = await UploadPart.find({ uploadId: upload._id as never }).sort({ index: 1 }).lean();
  // lean() hands back the driver's Binary type rather than a Buffer
  const buffers = parts.map((p) => {
    const data: unknown = p.data;
    return Buffer.isBuffer(data) ? data : Buffer.from((data as { buffer: Uint8Array }).buffer);
  });
  const file = Buffer.concat(buffers);
  if (parts.length !== upload.parts || file.length !== upload.size) throw new Error("The file did not arrive in full");
  return file;
}

export async function dropParts(uploadId: unknown): Promise<void> {
  await UploadPart.deleteMany({ uploadId: uploadId as never });
}

/** The browser says what the file is; the first bytes prove it. */
export function matchesType(file: Buffer, mimeType: string): boolean {
  const hex = file.subarray(0, 12).toString("hex");
  switch (mimeType) {
    case "image/jpeg":
      return hex.startsWith("ffd8ff");
    case "image/png":
      return hex.startsWith("89504e470d0a1a0a");
    case "application/pdf":
      return file.subarray(0, 1024).includes("%PDF-");
    case "video/mp4":
      return file.subarray(4, 8).toString("latin1") === "ftyp";
    default:
      return false;
  }
}

export { MessagingUpload };
