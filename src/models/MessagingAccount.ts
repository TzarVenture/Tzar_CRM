import mongoose, { Schema, Document, Model } from "mongoose";
import type { BusinessSlug } from "@/models/Lead";

/** A WhatsApp number or an email address that one brand sends from. Tokens stay in the server settings, not here. */
export interface IMessagingAccount extends Document {
  channel: "WHATSAPP" | "EMAIL";
  business: BusinessSlug;
  /** Name customers see: the WhatsApp display name, or the email sender name. */
  displayName: string;
  /** Phone number as shown by Meta, or the email address. */
  address: string;
  isActive: boolean;

  // WhatsApp
  phoneNumberId?: string;
  wabaId?: string;
  quality?: string;
  nameStatus?: string;
  connection?: string;
  messagingLimit?: string;

  // Email
  replyTo?: string;

  /** Set when sending had to stop for the whole account, e.g. an expired token or an unpaid bill. */
  blockedReason?: string;
  checkedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const MessagingAccountSchema: Schema<IMessagingAccount> = new Schema(
  {
    channel: { type: String, enum: ["WHATSAPP", "EMAIL"], required: true },
    business: { type: String, enum: ["tzar", "adshalaa", "crownleaf", "titepo"], required: true },
    displayName: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true },
    phoneNumberId: { type: String },
    wabaId: { type: String },
    quality: { type: String },
    nameStatus: { type: String },
    connection: { type: String },
    messagingLimit: { type: String },
    replyTo: { type: String },
    blockedReason: { type: String },
    checkedAt: { type: Date },
  },
  { timestamps: true }
);

// One sender per brand and channel
MessagingAccountSchema.index({ channel: 1, business: 1 }, { unique: true });
MessagingAccountSchema.index({ phoneNumberId: 1 }, { unique: true, partialFilterExpression: { phoneNumberId: { $type: "string" } } });

const MessagingAccount: Model<IMessagingAccount> =
  mongoose.models.MessagingAccount || mongoose.model<IMessagingAccount>("MessagingAccount", MessagingAccountSchema);

export default MessagingAccount;
