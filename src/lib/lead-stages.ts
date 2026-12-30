/** Safe to import from screens and server code. Same ids and order as DEFAULT_KANBAN_STAGES. */
export const STAGES = [
  { id: "new-lead", name: "New Lead" },
  { id: "contacted", name: "Contacted" },
  { id: "discovery-call", name: "Discovery Call" },
  { id: "proposal-sent", name: "Proposal Sent" },
  { id: "negotiation", name: "Negotiation" },
  { id: "closed-won", name: "Closed Won" },
  { id: "closed-lost", name: "Closed Lost" },
] as const;

export const stageName = (id?: string) => STAGES.find((s) => s.id === id)?.name ?? "New Lead";
