import mongoose, { Schema, Document, Model } from "mongoose";

/** People who asked not to be messaged. All four brands are one company, so an opt-out covers all of them. */
export interface IOptOut extends Document {
  channel: "WHATSAPP" | "EMAIL";
  contactKey: string;
  reason: string;
  createdAt: Date;
}

const OptOutSchema: Schema<IOptOut> = new Schema(
  {
    channel: { type: String, enum: ["WHATSAPP", "EMAIL"], required: true },
    contactKey: { type: String, required: true },
    reason: { type: String, default: "" },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

OptOutSchema.index({ channel: 1, contactKey: 1 }, { unique: true });

const OptOut: Model<IOptOut> = mongoose.models.OptOut || mongoose.model<IOptOut>("OptOut", OptOutSchema);

export default OptOut;
