import mongoose, { Schema, Document, Model } from "mongoose";
import type { BusinessSlug } from "@/models/Lead";

/** One person going through one follow-up plan. The messages themselves are queued when it starts. */
export interface IFollowUp extends Document {
  planId: mongoose.Types.ObjectId;
  planName: string;
  leadId: mongoose.Types.ObjectId;
  leadName: string;
  business: BusinessSlug;
  channel: "WHATSAPP" | "EMAIL";
  contactKey: string;
  status: "ACTIVE" | "STOPPED";
  stoppedReason?: string;
  startedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const FollowUpSchema: Schema<IFollowUp> = new Schema(
  {
    planId: { type: Schema.Types.ObjectId, ref: "FollowUpPlan", required: true, index: true },
    planName: { type: String, required: true },
    leadId: { type: Schema.Types.ObjectId, ref: "Lead", required: true, index: true },
    leadName: { type: String, default: "" },
    business: { type: String, enum: ["tzar", "adshalaa", "crownleaf", "titepo"], required: true },
    channel: { type: String, enum: ["WHATSAPP", "EMAIL"], required: true },
    contactKey: { type: String, required: true },
    status: { type: String, enum: ["ACTIVE", "STOPPED"], default: "ACTIVE", index: true },
    stoppedReason: { type: String },
    startedBy: { type: String, default: "" },
  },
  { timestamps: true }
);

// A person can only be in the same plan once at a time
FollowUpSchema.index(
  { planId: 1, contactKey: 1 },
  { unique: true, partialFilterExpression: { status: "ACTIVE" } }
);
FollowUpSchema.index({ channel: 1, business: 1, contactKey: 1, status: 1 });

const FollowUp: Model<IFollowUp> =
  mongoose.models.FollowUp || mongoose.model<IFollowUp>("FollowUp", FollowUpSchema);

export default FollowUp;
