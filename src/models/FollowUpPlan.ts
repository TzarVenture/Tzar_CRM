import mongoose, { Schema, Document, Model } from "mongoose";
import type { BusinessSlug } from "@/models/Lead";
import type { MediaType } from "@/models/Message";

export interface TemplateVariable {
  /** "body" or "header", then the position or name used by the template, e.g. "body:1". */
  key: string;
  /** A lead detail such as firstName, or "text" for fixed wording. */
  source: string;
  /** Fixed wording, or what to use when the lead has no such detail. */
  text: string;
}

export interface FollowUpStep {
  /** Hours after the plan starts for this person. 0 means straight away. */
  afterHours: number;
  templateName?: string;
  templateLanguage?: string;
  variables?: TemplateVariable[];
  /** Header file for WhatsApp, or an attachment for email. A public link, because uploaded files expire. */
  fileLink?: string;
  fileType?: MediaType;
  subject?: string;
  body?: string;
}

/** A reusable set of follow-up messages. It stops for a person as soon as they reply. */
export interface IFollowUpPlan extends Document {
  name: string;
  business: BusinessSlug;
  channel: "WHATSAPP" | "EMAIL";
  steps: FollowUpStep[];
  /** Start by itself for every new lead from the brand's website forms. */
  autoStart: boolean;
  isActive: boolean;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const FollowUpPlanSchema: Schema<IFollowUpPlan> = new Schema(
  {
    name: { type: String, required: true, trim: true },
    business: { type: String, enum: ["tzar", "adshalaa", "crownleaf", "titepo"], required: true, index: true },
    channel: { type: String, enum: ["WHATSAPP", "EMAIL"], required: true },
    steps: [
      new Schema(
        {
          afterHours: { type: Number, required: true, min: 0 },
          templateName: String,
          templateLanguage: String,
          variables: [new Schema({ key: String, source: String, text: String }, { _id: false })],
          fileLink: String,
          fileType: { type: String, enum: ["image", "document", "audio", "video"] },
          subject: String,
          body: String,
        },
        { _id: false }
      ),
    ],
    autoStart: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

const FollowUpPlan: Model<IFollowUpPlan> =
  mongoose.models.FollowUpPlan || mongoose.model<IFollowUpPlan>("FollowUpPlan", FollowUpPlanSchema);

export default FollowUpPlan;
