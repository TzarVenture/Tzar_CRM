import mongoose, { Schema, Document, Model } from "mongoose";
import type { BusinessSlug } from "@/models/Lead";

/** A bulk send. The per-person results live on the messages themselves, so the counts can never drift. */
export interface IMessageCampaign extends Document {
  name: string;
  business: BusinessSlug;
  channel: "WHATSAPP" | "EMAIL";
  accountId: mongoose.Types.ObjectId;
  /** What was sent, as shown to the user: template name or email subject, and the text. */
  title: string;
  preview: string;
  audience: { source: string; stages: string[]; from?: Date; to?: Date; picked: number };
  recipientCount: number;
  skipped: { invalid: number; optedOut: number; duplicate: number };
  status: "ACTIVE" | "PAUSED" | "CANCELLED";
  pausedReason?: string;
  /** True once every message has been saved. Until then it cannot be started. */
  prepared: boolean;
  scheduledAt: Date;
  createdBy: mongoose.Types.ObjectId;
  createdByName: string;
  /** Sent by the browser once per form, so a double click cannot start the campaign twice. */
  requestId: string;
  createdAt: Date;
  updatedAt: Date;
}

const MessageCampaignSchema: Schema<IMessageCampaign> = new Schema(
  {
    name: { type: String, required: true, trim: true },
    business: { type: String, enum: ["tzar", "adshalaa", "crownleaf", "titepo"], required: true, index: true },
    channel: { type: String, enum: ["WHATSAPP", "EMAIL"], required: true },
    accountId: { type: Schema.Types.ObjectId, ref: "MessagingAccount", required: true },
    title: { type: String, default: "" },
    preview: { type: String, default: "" },
    audience: {
      source: { type: String, default: "WEBSITE" },
      stages: [{ type: String }],
      from: Date,
      to: Date,
      picked: { type: Number, default: 0 },
    },
    recipientCount: { type: Number, default: 0 },
    skipped: {
      invalid: { type: Number, default: 0 },
      optedOut: { type: Number, default: 0 },
      duplicate: { type: Number, default: 0 },
    },
    status: { type: String, enum: ["ACTIVE", "PAUSED", "CANCELLED"], default: "ACTIVE" },
    pausedReason: { type: String },
    prepared: { type: Boolean, default: false },
    scheduledAt: { type: Date, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    createdByName: { type: String, default: "" },
    requestId: { type: String, required: true, unique: true },
  },
  { timestamps: true }
);

MessageCampaignSchema.index({ createdAt: -1 });

const MessageCampaign: Model<IMessageCampaign> =
  mongoose.models.MessageCampaign || mongoose.model<IMessageCampaign>("MessageCampaign", MessageCampaignSchema);

export default MessageCampaign;
