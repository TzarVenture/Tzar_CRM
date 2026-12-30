import "server-only";
import Conversation, { type IConversation } from "@/models/Conversation";
import FollowUp from "@/models/FollowUp";
import Message from "@/models/Message";
import MessagingAccount from "@/models/MessagingAccount";
import type { ILead } from "@/models/Lead";
import { formatPhone } from "./phone";
import { WINDOW_MS, windowOpen } from "./status";
import { contactKeyFor, whyNotMessaged, type Channel } from "./store";
import { readThread } from "./thread";
import type { ChannelState, ThreadView } from "./types";

/** Everything the conversation panel needs for one person: both channels, the messages, and running follow-ups. */
export async function buildThreadView(input: { lead?: ILead | null; conversation?: IConversation | null; business: string }): Promise<ThreadView> {
  const { lead, business } = input;
  const channels: ChannelState[] = [];
  const conversations: IConversation[] = [];

  for (const channel of ["WHATSAPP", "EMAIL"] as Channel[]) {
    const fromLead = lead ? contactKeyFor(channel, lead) : undefined;
    const own = input.conversation?.channel === channel ? input.conversation.contactKey : undefined;
    const key = own ?? (fromLead?.ok ? fromLead.key : undefined);
    if (!key) {
      channels.push({ channel, optedOut: false, unavailable: fromLead && !fromLead.ok ? fromLead.reason : "No contact details" });
      continue;
    }
    const [account, conversation, stopped] = await Promise.all([
      MessagingAccount.findOne({ channel, business } as object).lean(),
      Conversation.findOne({ channel, business, contactKey: key } as object),
      whyNotMessaged(channel, key),
    ]);
    if (conversation) conversations.push(conversation);
    channels.push({
      channel,
      address: channel === "EMAIL" ? key : key.startsWith("uid:") ? "Phone number hidden by WhatsApp" : formatPhone(key),
      optedOut: stopped === "asked",
      unavailable: !account?.isActive
        ? channel === "WHATSAPP"
          ? "No WhatsApp number is connected for this brand yet"
          : "No email address is connected for this brand yet"
        : account.blockedReason
          ? `Sending is stopped: ${account.blockedReason}`
          : stopped === "dead-address"
            ? `Mail to ${key} came back because the address does not work. Correct it on the lead`
            : undefined,
      windowEndsAt:
        channel === "WHATSAPP" && windowOpen(conversation?.lastInboundAt)
          ? new Date(conversation!.lastInboundAt!.getTime() + WINDOW_MS).toISOString()
          : undefined,
    });
  }

  const [messages, running] = await Promise.all([
    readThread(conversations, lead?._id),
    lead ? FollowUp.find({ leadId: lead._id, status: "ACTIVE" }).lean() : [],
  ]);
  const followUps = await Promise.all(
    running.map(async (f) => {
      const next = await Message.findOne({ followUpId: f._id, status: "QUEUED" }).sort({ dueAt: 1 }).select("dueAt").lean();
      return { id: String(f._id), planName: f.planName, channel: f.channel, next: next?.dueAt?.toISOString() };
    })
  );
  return {
    conversationId: input.conversation ? String(input.conversation._id) : undefined,
    business,
    name: lead?.fullName || input.conversation?.name || "Unknown",
    lead: lead
      ? {
          id: String(lead._id),
          customId: lead.leadCustomId,
          stageId: lead.stageId,
          service: lead.adshalaaData?.programName || lead.interestedServices?.[0] || "",
          phone: lead.phone,
          email: lead.email,
        }
      : undefined,
    channels,
    messages,
    // A plan whose messages have all gone out is finished
    followUps: followUps.filter((f) => f.next),
  };
}

