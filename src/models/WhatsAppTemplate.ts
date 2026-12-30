import mongoose, { Schema, Document, Model } from "mongoose";

/** A copy of the message templates held by Meta, so screens load fast. Meta stays the source of truth. */
export interface IWhatsAppTemplate extends Document {
  wabaId: string;
  metaId: string;
  name: string;
  language: string;
  category: string;
  status: string;
  components: unknown[];
  rejectedReason?: string;
  syncedAt: Date;
}

const WhatsAppTemplateSchema: Schema<IWhatsAppTemplate> = new Schema({
  wabaId: { type: String, required: true },
  metaId: { type: String, required: true },
  name: { type: String, required: true },
  language: { type: String, required: true },
  category: { type: String, default: "" },
  status: { type: String, default: "" },
  components: [Schema.Types.Mixed],
  rejectedReason: { type: String },
  syncedAt: { type: Date, required: true },
});

WhatsAppTemplateSchema.index({ wabaId: 1, name: 1, language: 1 }, { unique: true });

const WhatsAppTemplate: Model<IWhatsAppTemplate> =
  mongoose.models.WhatsAppTemplate || mongoose.model<IWhatsAppTemplate>("WhatsAppTemplate", WhatsAppTemplateSchema);

export default WhatsAppTemplate;
