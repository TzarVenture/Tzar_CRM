/** The lead details that can be placed in a message. */
export const LEAD_FIELDS = [
  { key: "firstName", label: "First name", fallback: "there" },
  { key: "fullName", label: "Full name", fallback: "there" },
  { key: "service", label: "Service or course asked about", fallback: "your enquiry" },
  { key: "company", label: "Company", fallback: "your company" },
  { key: "city", label: "City", fallback: "your city" },
  { key: "brand", label: "Our brand name", fallback: "" },
] as const;

export const BRAND_NAMES: Record<string, string> = {
  tzar: "Tzar Digital Agency",
  adshalaa: "Adshalaa",
  crownleaf: "CrownLeaf",
  titepo: "Titepo",
};

export interface LeadLike {
  fullName?: string;
  companyName?: string;
  city?: string;
  business?: string;
  interestedServices?: string[];
  adshalaaData?: { programName?: string; courseName?: string };
}

const PLACEHOLDER_NAMES = new Set(["anonymous lead", "whatsapp contact", "unknown", "n/a", "test"]);

const squeeze = (s: string) => s.replace(/\s+/g, " ").trim();
const ACRONYMS: Record<string, string> = { seo: "SEO", ppc: "PPC", smo: "SMO", smm: "SMM", ui: "UI", ux: "UX", ai: "AI", crm: "CRM", wordpress: "WordPress" };

/**
 * The service as a customer should read it. Website leads store a slug ("seo-services"); ad leads store the
 * form answers joined together, often with a budget: "Shopify E-Commerce Store (50,000 + Inr Shopify)".
 * The budget must never be quoted back to them. Returns "" when nothing presentable is left.
 */
export function serviceName(raw: string): string {
  let s = squeeze(raw);
  if (/test lead/i.test(s)) return "";
  if (!s.includes(" ")) s = s.replace(/[-_]+/g, " ");
  // Keep "(SEO)", drop "(30000 Inr Wordpress)", "(Graduate)", "(20 - 50 Gifts)"
  s = squeeze(s.replace(/\s*\((?![A-Z]{2,5}\)).*$/, ""));
  if (/\b(inr|rs|price|budget)\b|₹|\d{4,}/i.test(s)) return "";
  if (/^admission in?quiry$/i.test(s)) return "admission";
  return s.replace(/[A-Za-z]+/g, (w) => ACRONYMS[w.toLowerCase()] ?? w);
}

export function leadValues(lead: LeadLike): Record<string, string> {
  const name = squeeze(lead.fullName ?? "");
  const known = name && !PLACEHOLDER_NAMES.has(name.toLowerCase()) ? name : "";
  const first = known.split(" ")[0] ?? "";
  const course = lead.adshalaaData?.programName || lead.adshalaaData?.courseName;
  return {
    firstName: first ? first.charAt(0).toUpperCase() + first.slice(1) : "",
    fullName: known,
    service: serviceName(course || lead.interestedServices?.[0] || ""),
    company: (lead.companyName ?? "").trim(),
    city: (lead.city ?? "").trim(),
    brand: BRAND_NAMES[lead.business ?? ""] ?? "",
  };
}

const fallbackFor = (key: string) => LEAD_FIELDS.find((f) => f.key === key)?.fallback ?? "";

/** Fills {{firstName}} and friends in email text. An unknown name is left as typed so the mistake is visible. */
export function fillText(text: string, lead: LeadLike): string {
  const values = leadValues(lead);
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, key: string) =>
    key in values ? values[key] || fallbackFor(key) : whole
  );
}

/** Names inside {{ }} that the CRM does not know. */
export function unknownFields(text: string): string[] {
  const known = new Set<string>(LEAD_FIELDS.map((f) => f.key));
  return [...new Set([...text.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)].map((m) => m[1]).filter((k) => !known.has(k)))];
}

/** One template variable: a lead detail with a fallback, or fixed wording. */
export function resolveVariable(source: string, text: string, lead: LeadLike): string {
  if (source === "text") return text.trim();
  return leadValues(lead)[source] || text.trim() || fallbackFor(source);
}
