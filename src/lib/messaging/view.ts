import "server-only";
import Conversation, { type IConversation } from "@/models/Conversation";
import FollowUp from "@/models/FollowUp";
import Message from "@/models/Message";
import MessagingAccount, { type IMessagingAccount } from "@/models/MessagingAccount";
import type { ILead } from "@/models/Lead";
import { formatPhone } from "./phone";
import { WINDOW_MS, windowOpen } from "./status";
import { contactKeyFor, whyNotMessaged, type Channel } from "./store";
import { readThread } from "./thread";
import type { ChannelState, ThreadView } from "./types";

function whyUnavailable(channel: Channel, key: string, account: Pick<IMessagingAccount, "isActive" | "blockedReason"> | null, stopped: "asked" | "dead-address" | null) {
  if (!account?.isActive) return channel === "WHATSAPP" ? "No WhatsApp number is connected for this brand yet" : "No email address is connected for this brand yet";
  if (account.blockedReason) return `Sending is stopped: ${account.blockedReason}`;
  if (stopped === "dead-address") return `Mail to ${key} came back because the address does not work. Correct it on the lead`;
  return undefined;
}

async function runningPlans(leadId: unknown, channel: Channel) {
  const running = await FollowUp.find({ leadId: leadId as never, channel, status: "ACTIVE" }).lean();
  const plans = await Promise.all(
    running.map(async (f) => {
      const next = await Message.findOne({ followUpId: f._id, status: "QUEUED" }).sort({ dueAt: 1 }).select("dueAt").lean();
      return { id: String(f._id), planName: f.planName, channel: f.channel, next: next?.dueAt?.toISOString() };
    })
  );
  // A plan whose messages have all gone out is finished
  return plans.filter((f) => f.next);
}

/** Everything the chat needs for one person on one channel: the messages, what can be sent now, and running plans. */
export async function buildThreadView(input: { lead?: ILead | null; conversation?: IConversation | null; business: string; channel: Channel }): Promise<ThreadView> {
  const { lead, business, channel } = input;
  const fromLead = lead ? contactKeyFor(channel, lead) : undefined;
  const key = input.conversation?.contactKey ?? (fromLead?.ok ? fromLead.key : undefined);

  const [account, conversation, stopped, linked, followUps] = await Promise.all([
    MessagingAccount.findOne({ channel, business } as object).lean(),
    input.conversation ?? (key ? Conversation.findOne({ channel, business, contactKey: key } as object) : null),
    key ? whyNotMessaged(channel, key) : null,
    // The number or address on the lead may have been corrected since, so what was said on the old one still shows
    lead ? Conversation.find({ leadId: lead._id, channel, business } as object).select("_id") : [],
    lead ? runningPlans(lead._id, channel) : [],
  ]);
  const messages = await readThread([...(conversation ? [conversation] : []), ...linked], channel === "WHATSAPP" ? lead?._id : undefined);

  const state: ChannelState = key
    ? {
        channel,
        address: channel === "EMAIL" ? key : key.startsWith("uid:") ? "Phone number hidden by WhatsApp" : formatPhone(key),
        optedOut: stopped === "asked",
        unavailable: whyUnavailable(channel, key, account, stopped),
        windowEndsAt: channel === "WHATSAPP" && windowOpen(conversation?.lastInboundAt) ? new Date(conversation!.lastInboundAt!.getTime() + WINDOW_MS).toISOString() : undefined,
      }
    : { channel, optedOut: false, unavailable: fromLead && !fromLead.ok ? fromLead.reason : "No contact details" };

  return {
    conversationId: conversation ? String(conversation._id) : linked[0] ? String(linked[0]._id) : undefined,
    channel,
    repliesTo: channel === "EMAIL" ? account?.replyTo || account?.address : undefined,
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
    channels: [state],
    messages,
    followUps,
  };
}
