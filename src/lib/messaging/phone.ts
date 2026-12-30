/**
 * Turns whatever was typed into a form into the digits WhatsApp expects (country code first, no plus sign).
 * Only a 10-digit Indian mobile gets 91 added. Anything unclear is reported, never guessed: a wrong guess sends
 * a lead's message to a stranger.
 */
export type PhoneResult = { ok: true; digits: string } | { ok: false; reason: string };

export function normalisePhone(input: string | undefined | null): PhoneResult {
  const raw = (input ?? "").trim();
  if (!raw) return { ok: false, reason: "No phone number" };
  let digits = raw.replace(/\D/g, "");
  if (!digits) return { ok: false, reason: "No phone number" };

  const international = raw.startsWith("+") || digits.startsWith("00");
  if (digits.startsWith("00")) digits = digits.slice(2);

  if (!international) {
    if (/^0[6-9]\d{9}$/.test(digits)) digits = digits.slice(1);
    if (/^[6-9]\d{9}$/.test(digits)) return { ok: true, digits: `91${digits}` };
    if (digits.length === 10) return { ok: false, reason: "Not a valid Indian mobile number and has no country code" };
  }

  if (digits.startsWith("91")) {
    if (/^91[6-9]\d{9}$/.test(digits)) return { ok: true, digits };
    return { ok: false, reason: "Not a valid Indian mobile number" };
  }
  if (digits.length < 10 || digits.length > 15 || digits.startsWith("0")) {
    return { ok: false, reason: "Phone number is not complete" };
  }
  if (!international) return { ok: false, reason: "The country code is unclear. Add + in front of it" };
  return { ok: true, digits };
}

/** 919876543210 -> +91 98765 43210 */
export function formatPhone(digits: string): string {
  const m = digits.match(/^91(\d{5})(\d{5})$/);
  return m ? `+91 ${m[1]} ${m[2]}` : `+${digits}`;
}

export function normaliseEmail(input: string | undefined | null): string | null {
  const email = (input ?? "").trim().toLowerCase();
  // Old WhatsApp leads were given a made-up address ending in @whatsapp.inbound
  if (email.endsWith("@whatsapp.inbound")) return null;
  return /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/.test(email) ? email : null;
}
