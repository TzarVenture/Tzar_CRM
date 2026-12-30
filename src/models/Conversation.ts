import mongoose, { Schema, Document, Model } from "mongoose";
import type { BusinessSlug } from "@/models/Lead";

/**
 * One person talking to one brand on one channel. The same person often has several lead records (they filled in
 * two forms), so conversations are keyed on the normalised phone number or email address, not on the lead.
 */
export interface IConversation extends Document {
  channel: "WHATSAPP" | "EMAIL";
  business: BusinessSlug;
  /** Digits with country code, an email address, or "uid:..." when WhatsApp hides the phone number. */
  contactKey: string;
  name: string;
  leadId?: mongoose.Types.ObjectId;
  waUserId?: string;
  /** WhatsApp allows free-form messages for 24 hours after this. */
  lastInboundAt?: Date;
  lastMessageAt?: Date;
  lastPreview?: string;
  lastDirection?: "INBOUND" | "OUTBOUND";
  /** The chat was deleted in the CRM. The next message brings it back. */
  hidden?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ConversationSchema: Schema<IConversation> = new Schema(
  {
    channel: { type: String, enum: ["WHATSAPP", "EMAIL"], required: true },
    business: { type: String, enum: ["tzar", "adshalaa", "crownleaf", "titepo"], required: true },
    contactKey: { type: String, required: true },
    name: { type: String, default: "" },
    leadId: { type: Schema.Types.ObjectId, ref: "Lead", index: true },
    waUserId: { type: String },
    lastInboundAt: { type: Date },
    lastMessageAt: { type: Date },
    lastPreview: { type: String },
    lastDirection: { type: String, enum: ["INBOUND", "OUTBOUND"] },
    hidden: { type: Boolean },
  },
  { timestamps: true }
);

ConversationSchema.index({ channel: 1, business: 1, contactKey: 1 }, { unique: true });
ConversationSchema.index({ channel: 1, business: 1, lastMessageAt: -1 });

const Conversation: Model<IConversation> =
  mongoose.models.Conversation || mongoose.model<IConversation>("Conversation", ConversationSchema);

export default Conversation;
