import type { MessageStatus } from "@/models/Message";

/**
 * Delivery reports can arrive late, twice or out of order. For each new status, this lists the statuses it may
 * replace, so "delivered" arriving after "read" changes nothing.
 */
export const CAN_REPLACE: Partial<Record<MessageStatus, MessageStatus[]>> = {
  SENT: ["QUEUED", "SENDING", "UNCONFIRMED"],
  DELIVERED: ["QUEUED", "SENDING", "UNCONFIRMED", "SENT"],
  READ: ["QUEUED", "SENDING", "UNCONFIRMED", "SENT", "DELIVERED"],
  FAILED: ["QUEUED", "SENDING", "UNCONFIRMED", "SENT"],
};

export function mayReplace(current: MessageStatus, next: MessageStatus): boolean {
  return CAN_REPLACE[next]?.includes(current) ?? false;
}

export const WINDOW_MS = 24 * 60 * 60 * 1000;

/** WhatsApp allows free-form messages for 24 hours after the customer last wrote. */
export function windowOpen(lastInboundAt: Date | string | undefined | null, now = Date.now()): boolean {
  if (!lastInboundAt) return false;
  return now - new Date(lastInboundAt).getTime() < WINDOW_MS;
}
