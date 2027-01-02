/** What a bulk message is doing now. It follows from its status, its time and whether anyone is still waiting. */
export const CAMPAIGN_STATES = ["sending", "scheduled", "paused", "finished", "cancelled"] as const;
export type CampaignState = (typeof CAMPAIGN_STATES)[number];

export function campaignStateOf(c: { status: string; scheduledAt: string | Date; waiting: number }, now = Date.now()): CampaignState {
  if (c.status === "CANCELLED") return "cancelled";
  if (c.status === "PAUSED") return "paused";
  if (!c.waiting) return "finished";
  return new Date(c.scheduledAt).getTime() > now ? "scheduled" : "sending";
}

/** The same rule as a database filter. `waiting` holds the bulk messages that still have someone waiting. */
export function campaignStateFilter(state: CampaignState, waiting: unknown[], now = Date.now()): Record<string, unknown> {
  if (state === "cancelled") return { status: "CANCELLED" };
  if (state === "paused") return { status: "PAUSED" };
  if (state === "finished") return { status: "ACTIVE", _id: { $nin: waiting } };
  return { status: "ACTIVE", _id: { $in: waiting }, scheduledAt: state === "scheduled" ? { $gt: new Date(now) } : { $lte: new Date(now) } };
}
