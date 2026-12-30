import "server-only";
import { z } from "zod";
import mongoose from "mongoose";
import Lead, { type ILead } from "@/models/Lead";
import OptOut from "@/models/OptOut";
import { STAGE_IDS } from "@/lib/leads-query";
import { contactKeyFor, type Channel } from "./store";

export const MAX_RECIPIENTS = 5000;

export const audienceSchema = z.object({
  /** Prefix of the lead source: WEBSITE covers all website forms */
  source: z.enum(["WEBSITE", "META_LEAD_AD", "WHATSAPP_INBOUND", "MANUAL", "ALL"]).default("WEBSITE"),
  stages: z.array(z.enum(STAGE_IDS)).default([]),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  /** Leads ticked in the pipeline. When given, the other filters are ignored. */
  leadIds: z.array(z.string().refine((s) => mongoose.isValidObjectId(s))).max(MAX_RECIPIENTS).optional(),
});
export type Audience = z.infer<typeof audienceSchema>;

export interface Resolved {
  people: { key: string; lead: ILead }[];
  matched: number;
  skipped: { invalid: number; optedOut: number; duplicate: number };
  /** Examples of details that need fixing, so they can be corrected in the pipeline */
  invalidExamples: { id: string; name: string; value: string; reason: string }[];
}

/** Finds who would receive a bulk message: one entry per person, however many forms they filled in. */
export async function resolveAudience(channel: Channel, business: string, a: Audience): Promise<Resolved> {
  const filter: Record<string, unknown> = { business, status: "ACTIVE" };
  if (a.leadIds?.length) {
    filter._id = { $in: a.leadIds };
  } else {
    if (a.source !== "ALL") filter.source = { $regex: `^${a.source}` };
    if (a.stages.length) filter.stageId = { $in: a.stages };
    if (a.from || a.to) filter.createdAt = { ...(a.from ? { $gte: new Date(a.from) } : {}), ...(a.to ? { $lte: new Date(a.to) } : {}) };
  }
  // Newest first, so the latest enquiry is the one used to fill in the message
  const leads = await Lead.find(filter as object)
    .select("fullName email phone companyName city business interestedServices adshalaaData.programName adshalaaData.courseName leadCustomId")
    .sort({ createdAt: -1 })
    .limit(MAX_RECIPIENTS + 1)
    .lean<ILead[]>();

  const out: Resolved = { people: [], matched: leads.length, skipped: { invalid: 0, optedOut: 0, duplicate: 0 }, invalidExamples: [] };
  const optedOut = new Set((await OptOut.find({ channel }).select("contactKey").lean()).map((o) => o.contactKey));
  const seen = new Set<string>();
  for (const lead of leads) {
    const contact = contactKeyFor(channel, lead);
    if (!contact.ok) {
      out.skipped.invalid++;
      if (out.invalidExamples.length < 10) {
        out.invalidExamples.push({ id: String(lead._id), name: lead.fullName, value: (channel === "EMAIL" ? lead.email : lead.phone) || "Empty", reason: contact.reason });
      }
    } else if (seen.has(contact.key)) {
      out.skipped.duplicate++;
    } else {
      seen.add(contact.key);
      if (optedOut.has(contact.key)) out.skipped.optedOut++;
      else out.people.push({ key: contact.key, lead });
    }
  }
  return out;
}
