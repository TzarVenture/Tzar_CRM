import mongoose, { Schema, Document, Model } from "mongoose";
import type { MediaType } from "@/models/Message";

/**
 * A file on its way out. Vercel refuses request bodies over about 4.5 MB, so the browser sends the file in pieces.
 * WhatsApp files go straight on to Meta and the pieces are deleted at once. Email attachments wait here until they
 * are sent. Whatever is left is removed by the database after 48 hours: the CRM does not keep files.
 */
export interface IMessagingUpload extends Document {
  fileName: string;
  mimeType: string;
  type: MediaType;
  size: number;
  parts: number;
  accountId: mongoose.Types.ObjectId;
  /** Set once Meta holds the file. */
  metaMediaId?: string;
  ready: boolean;
  createdBy: mongoose.Types.ObjectId;
  expiresAt: Date;
}

const MessagingUploadSchema: Schema<IMessagingUpload> = new Schema({
  fileName: { type: String, required: true },
  mimeType: { type: String, required: true },
  type: { type: String, enum: ["image", "document", "audio", "video"], required: true },
  size: { type: Number, required: true },
  parts: { type: Number, required: true },
  accountId: { type: Schema.Types.ObjectId, ref: "MessagingAccount", required: true },
  metaMediaId: { type: String },
  ready: { type: Boolean, default: false },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  expiresAt: { type: Date, required: true },
});
MessagingUploadSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const UploadPartSchema = new Schema({
  uploadId: { type: Schema.Types.ObjectId, required: true },
  index: { type: Number, required: true },
  data: { type: Buffer, required: true },
  expiresAt: { type: Date, required: true },
});
UploadPartSchema.index({ uploadId: 1, index: 1 }, { unique: true });
UploadPartSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const MessagingUpload: Model<IMessagingUpload> =
  mongoose.models.MessagingUpload || mongoose.model<IMessagingUpload>("MessagingUpload", MessagingUploadSchema);

export interface IUploadPart {
  uploadId: mongoose.Types.ObjectId;
  index: number;
  data: Buffer;
  expiresAt: Date;
}
export const UploadPart: Model<IUploadPart> =
  (mongoose.models.UploadPart as Model<IUploadPart>) || mongoose.model<IUploadPart>("UploadPart", UploadPartSchema as unknown as Schema<IUploadPart>);

export default MessagingUpload;
