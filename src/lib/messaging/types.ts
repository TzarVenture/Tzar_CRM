import type { MediaType, MessageStatus } from "@/models/Message";

/** Shapes shared by the API and the screens. */
export interface ThreadMessage {
  id: string;
  channel: "WHATSAPP" | "EMAIL";
  direction: "INBOUND" | "OUTBOUND";
  content: string;
  subject?: string;
  status: MessageStatus;
  errorReason?: string;
  /** Set when a failed message cannot simply be sent again. */
  retryProblem?: string;
  sender: string;
  at: string;
  scheduled: boolean;
  template?: string;
  origin?: "bulk" | "follow-up";
  attachment?: { type: MediaType; fileName?: string; link?: string; viewable: boolean };
}

export interface ChannelState {
  channel: "WHATSAPP" | "EMAIL";
  /** Why this channel cannot be used right now, in words for the user. */
  unavailable?: string;
  address?: string;
  /** WhatsApp: free-form messages allowed until this time. */
  windowEndsAt?: string;
  optedOut: boolean;
}

export interface ThreadView {
  channel: "WHATSAPP" | "EMAIL";
  /** Email answers do not come into the CRM. They arrive in this mailbox. */
  repliesTo?: string;
  /** Owner and admins can clear and delete chats for the whole team. */
  canRemove?: boolean;
  conversationId?: string;
  business: string;
  name: string;
  lead?: { id: string; customId: string; stageId: string; service: string; phone: string; email: string };
  channels: ChannelState[];
  messages: ThreadMessage[];
  followUps: { id: string; planName: string; channel: "WHATSAPP" | "EMAIL"; next?: string }[];
}

export interface ConversationRow {
  id: string;
  channel: "WHATSAPP" | "EMAIL";
  business: string;
  name: string;
  contact: string;
  preview: string;
  direction?: "INBOUND" | "OUTBOUND";
  at?: string;
  unread: number;
}

export interface TemplateView {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  rejectedReason?: string;
  headerText?: string;
  headerMedia?: MediaType;
  body: string;
  footer?: string;
  buttons: { type: string; text: string }[];
  variableKeys: string[];
  unsupported?: string;
}

export interface SenderView {
  _id: string;
  channel: "WHATSAPP" | "EMAIL";
  business: string;
  displayName: string;
  address: string;
  replyTo?: string;
  wabaId?: string;
  quality?: string;
  nameStatus?: string;
  connection?: string;
  messagingLimit?: string;
  blockedReason?: string;
  checkedAt?: string;
}
