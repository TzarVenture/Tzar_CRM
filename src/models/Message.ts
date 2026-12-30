import mongoose, { Schema, Document, Model } from "mongoose";

/** "GMAIL" only appears on old records; new email uses "EMAIL". */
export type MessageChannel = "WHATSAPP" | "EMAIL" | "GMAIL" | "SYSTEM_NOTE";
export type MessageDirection = "INBOUND" | "OUTBOUND";

/**
 * An outgoing message moves QUEUED -> SENDING -> SENT -> DELIVERED -> READ, or ends in FAILED or CANCELLED.
 * PAUSED      held back by a paused bulk campaign.
 * UNCONFIRMED the request left the CRM but no answer came back. It may have been sent, so it is never retried
 *             automatically; a delivery report from WhatsApp or the email service settles it.
 */
export type MessageStatus =
  | "QUEUED"
  | "PAUSED"
  | "SENDING"
  | "UNCONFIRMED"
  | "SENT"
  | "DELIVERED"
  | "READ"
  | "FAILED"
  | "CANCELLED";

export type MessageKind = "text" | "template" | "image" | "video" | "document" | "audio" | "email" | "other";
export type MediaType = "image" | "document" | "audio" | "video";

export interface MessageAttachment {
  type: MediaType;
  fileName?: string;
  mimeType?: string;
  size?: number;
  /** File held by Meta. Meta deletes it after about 30 days. */
  metaMediaId?: string;
  /** A public https link, used instead of an uploaded file. */
  link?: string;
  /** A file waiting in the temporary upload store (email attachments only). */
  uploadId?: mongoose.Types.ObjectId;
}

export interface MessageTemplateRef {
  name: string;
  language: string;
  category?: string;
  /** The components sent to Meta, already filled in for this person. */
  components: unknown[];
}

export interface IMessage extends Document {
  leadId?: mongoose.Types.ObjectId;
  clientId?: mongoose.Types.ObjectId;
  channel: MessageChannel;
  direction: MessageDirection;
  senderId?: mongoose.Types.ObjectId;
  senderInfo?: { name: string; phoneOrEmail?: string };
  content?: string;
  mediaUrls?: string[];
  mediaType?: MediaType;
  status: MessageStatus;
  /** Used by records made before the messaging rebuild. New records use providerId. */
  externalMessageId?: string;
  gmailThreadId?: string;
  isRead: boolean;

  // ─── Messaging system ───────────────────────────────────────────────
  conversationId?: mongoose.Types.ObjectId;
  accountId?: mongoose.Types.ObjectId;
  business?: string;
  to?: string;
  kind?: MessageKind;
  subject?: string;
  template?: MessageTemplateRef;
  attachment?: MessageAttachment;
  /** Id given by WhatsApp or the email service. Unique, so a repeated webhook cannot add a message twice. */
  providerId?: string;
  /** Unique key that stops the same send being queued twice. */
  dedupeKey?: string;
  dueAt?: Date;
  leaseUntil?: Date;
  requestStartedAt?: Date;
  attempts: number;
  campaignId?: mongoose.Types.ObjectId;
  followUpId?: mongoose.Types.ObjectId;
  errorCode?: string;
  errorReason?: string;
  sentAt?: Date;
  deliveredAt?: Date;
  readAt?: Date;
  /** Removed from the chat in the CRM. The record stays, because sending, delivery reports and duplicate checks need it. */
  hiddenAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const MessageSchema: Schema<IMessage> = new Schema(
  {
    leadId: { type: Schema.Types.ObjectId, ref: "Lead", index: true },
    clientId: { type: Schema.Types.ObjectId, ref: "Client", index: true },
    channel: { type: String, enum: ["WHATSAPP", "EMAIL", "GMAIL", "SYSTEM_NOTE"], required: true, index: true },
    direction: { type: String, enum: ["INBOUND", "OUTBOUND"], required: true, index: true },
    senderId: { type: Schema.Types.ObjectId, ref: "User" },
    senderInfo: { name: String, phoneOrEmail: String },
    // A photo without a caption has no text, so this may be empty
    content: { type: String, default: "" },
    mediaUrls: [{ type: String }],
    mediaType: { type: String, enum: ["image", "document", "audio", "video"] },
    status: {
      type: String,
      enum: ["QUEUED", "PAUSED", "SENDING", "UNCONFIRMED", "SENT", "DELIVERED", "READ", "FAILED", "CANCELLED"],
      default: "SENT",
      index: true,
    },
    externalMessageId: { type: String, index: true, sparse: true },
    gmailThreadId: { type: String, index: true, sparse: true },
    isRead: { type: Boolean, default: false },

    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation" },
    accountId: { type: Schema.Types.ObjectId, ref: "MessagingAccount" },
    business: { type: String },
    to: { type: String },
    kind: { type: String, enum: ["text", "template", "image", "video", "document", "audio", "email", "other"] },
    subject: { type: String },
    template: {
      type: new Schema(
        { name: String, language: String, category: String, components: [Schema.Types.Mixed] },
        { _id: false }
      ),
      default: undefined,
    },
    attachment: {
      type: new Schema(
        {
          type: { type: String, enum: ["image", "document", "audio", "video"] },
          fileName: String,
          mimeType: String,
          size: Number,
          metaMediaId: String,
          link: String,
          uploadId: { type: Schema.Types.ObjectId, ref: "MessagingUpload" },
        },
        { _id: false }
      ),
      default: undefined,
    },
    providerId: { type: String },
    dedupeKey: { type: String },
    dueAt: { type: Date },
    leaseUntil: { type: Date },
    requestStartedAt: { type: Date },
    attempts: { type: Number, default: 0 },
    campaignId: { type: Schema.Types.ObjectId, ref: "MessageCampaign" },
    followUpId: { type: Schema.Types.ObjectId, ref: "FollowUp" },
    errorCode: { type: String },
    errorReason: { type: String },
    sentAt: { type: Date },
    deliveredAt: { type: Date },
    readAt: { type: Date },
    hiddenAt: { type: Date },
  },
  { timestamps: true }
);

MessageSchema.index({ leadId: 1, createdAt: 1 });
MessageSchema.index({ conversationId: 1, createdAt: -1 });
// The sending queue: what is due next
MessageSchema.index({ status: 1, dueAt: 1 });
MessageSchema.index({ campaignId: 1, status: 1 });
MessageSchema.index({ followUpId: 1, status: 1 });
// Partial, so the older records without these fields are left alone
MessageSchema.index({ providerId: 1 }, { unique: true, partialFilterExpression: { providerId: { $type: "string" } } });
MessageSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } });

const Message: Model<IMessage> =
  mongoose.models.Message || mongoose.model<IMessage>("Message", MessageSchema);

export default Message;
