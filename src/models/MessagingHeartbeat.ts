import mongoose, { Schema, Document, Model } from "mongoose";

/** When the outside timer last called us. Without it, scheduled messages and follow-ups never go out, so the owner must be able to see it. */
export interface IMessagingHeartbeat extends Document {
  name: string;
  at: Date;
}

const MessagingHeartbeatSchema: Schema<IMessagingHeartbeat> = new Schema({
  name: { type: String, required: true, unique: true },
  at: { type: Date, required: true },
});

const MessagingHeartbeat: Model<IMessagingHeartbeat> =
  mongoose.models.MessagingHeartbeat || mongoose.model<IMessagingHeartbeat>("MessagingHeartbeat", MessagingHeartbeatSchema);

export default MessagingHeartbeat;
