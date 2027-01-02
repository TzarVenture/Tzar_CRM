import type { ILead } from "@/models/Lead";

export type LeadRow = Partial<ILead>;

export const LEAD_BRANDS: Record<string, { label: string; logo: string }> = {
  tzar: { label: "Tzar", logo: "/tzar-logo.png" },
  adshalaa: { label: "Adshalaa", logo: "/adshalaa-logo.png" },
  crownleaf: { label: "CrownLeaf", logo: "/Crownleaf-logo.png" },
  titepo: { label: "Titepo", logo: "/titepo-logo.png" },
};

export const rupees = (n?: number) => `₹${(n ?? 0).toLocaleString("en-IN")}`;

/** META_LEAD_AD becomes "Meta lead ad" */
export function sourceLabel(source?: string): string {
  if (!source) return "Unknown";
  const text = source.replace(/_/g, " ").toLowerCase();
  return (text.charAt(0).toUpperCase() + text.slice(1)).replace("Whatsapp", "WhatsApp");
}

/** Always India time. The server runs on UTC, so without this it writes a different time from the browser. */
const when = (d: Date | string | undefined, options: Intl.DateTimeFormatOptions) => (d ? new Date(d).toLocaleString("en-GB", { ...options, timeZone: "Asia/Kolkata" }) : "");
export const dateTime = (d?: Date | string) => when(d, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
export const shortDate = (d?: Date | string) => when(d, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

/** A first reply is due within a day of the enquiry. Once a lead has moved on, the deadline no longer matters. */
export const replyOverdue = (lead: LeadRow) =>
  (lead.stageId ?? "new-lead") === "new-lead" && lead.status !== "CONVERTED" && Boolean(lead.slaDeadline) && new Date(lead.slaDeadline!) < new Date();

export function interestOf(lead: LeadRow): string {
  const first = lead.interestedServices?.[0];
  if (first && first !== "General Inquiry" && first !== "Meta Lead Ad Form") return first;
  return lead.titepoData?.eventType || lead.tzarData?.serviceNeeded || lead.adshalaaData?.courseName || lead.adshalaaData?.programName || lead.crownleafData?.giftingOccasion || "";
}

/** What the person filled in, and nothing they did not. */
export function answersOf(lead: LeadRow): { label: string; value: string }[] {
  const t = lead.tzarData, a = lead.adshalaaData, c = lead.crownleafData, p = lead.titepoData;
  const rows: [string, unknown][] = [
    ["Interested in", lead.interestedServices?.filter(Boolean).join(", ")],
    ["Service needed", t?.serviceNeeded],
    ["Budget given", t?.budget],
    ["Wants to start", t?.timeline],
    ["Website", t?.domain || t?.hasWebsite],
    ["Type of company", t?.companyType],
    ["Internship", t?.internshipType],
    ["Course", a?.courseName || a?.programName],
    ["Student or working", a?.studentStatus || a?.professionalStatus],
    ["How they want to learn", a?.learningMode],
    ["Batch", a?.batch],
    ["Career goal", a?.careerGoal || a?.goals],
    ["Works at", [a?.designation, a?.company].filter(Boolean).join(", ")],
    ["Experience", a?.experience],
    ["Date of birth", a?.dob],
    ["Emergency contact", [a?.emergencyContact?.name, a?.emergencyContact?.relation, a?.emergencyContact?.phone].filter(Boolean).join(", ")],
    ["Occasion", c?.giftingOccasion || p?.eventType],
    ["Gift type", c?.giftingCategory],
    ["Gifts are for", c?.recipientType],
    ["Quantity", c?.boxQuantity || c?.quantityUnits || p?.kidsCount],
    ["Budget for each", c?.budgetPerBox || p?.budgetPerGift],
    ["Branding", c?.customBranding],
    ["Age group", p?.childAgeGroup],
    ["Event date", p?.eventDate],
    ["Address", p?.streetAddress],
    ["Special requirements", p?.specialRequirements],
    ...(lead.metaFormFields ?? []).map((f): [string, unknown] => [f.label, f.value]),
  ];
  const seen = new Set<string>();
  return rows.flatMap(([label, raw]) => {
    const value = String(raw ?? "").trim();
    // The same answer is often saved twice, once by the form and once by Facebook
    if (!value || seen.has(value.toLowerCase())) return [];
    seen.add(value.toLowerCase());
    return [{ label, value }];
  });
}
