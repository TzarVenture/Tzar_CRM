import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { GraphError, NoAnswerError } from "./graph";

/** The only place that talks to Brevo, which sends the CRM's email. */
const BASE = () => process.env.BREVO_API_URL || "https://api.brevo.com/v3";
export const emailConfigured = () => Boolean(process.env.BREVO_API_KEY);

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = process.env.BREVO_API_KEY;
  if (!key) throw new GraphError("The email service key (BREVO_API_KEY) is not set on the server", 401, 0);
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${BASE()}${path}`, {
      ...init,
      headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    text = await res.text();
  } catch (err) {
    throw new NoAnswerError(err instanceof Error ? err.message : "No answer from the email service");
  }
  let body: { message?: string } | null = null;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    // handled below
  }
  if (res.status >= 500) throw new NoAnswerError(`The email service answered with status ${res.status}`);
  if (!res.ok) throw new GraphError(body?.message || "The email service refused the request", res.status, res.status);
  return body as T;
}

export interface EmailToSend {
  from: { name: string; email: string };
  to: { name?: string; email: string };
  replyTo?: string;
  subject: string;
  text: string;
  ref: string;
  attachment?: { name: string; content?: string; url?: string };
  /** Bulk and follow-up email must let people unsubscribe. */
  unsubscribeUrl?: string;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Plain writing in, simple clean HTML out: paragraphs, line breaks and clickable links. */
export function emailHtml(text: string, unsubscribeUrl?: string): string {
  const paragraphs = text
    .trim()
    .split(/\n{2,}/)
    .map((p) => {
      const safe = escapeHtml(p).replace(/\n/g, "<br>");
      return `<p style="margin:0 0 16px">${safe.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}">${u}</a>`)}</p>`;
    })
    .join("");
  const footer = unsubscribeUrl
    ? `<p style="margin:32px 0 0;font-size:12px;color:#667">You are receiving this because you contacted us. <a href="${escapeHtml(unsubscribeUrl)}" style="color:#667">Unsubscribe</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1c241f"><div style="max-width:600px">${paragraphs}${footer}</div></body></html>`;
}

export async function sendEmail(e: EmailToSend): Promise<string> {
  const headers: Record<string, string> = { "X-Mailin-custom": e.ref };
  if (e.unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${e.unsubscribeUrl.replace("/unsubscribe/", "/api/v1/unsubscribe/")}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  const res = await call<{ messageId: string }>("/smtp/email", {
    method: "POST",
    body: JSON.stringify({
      sender: e.from,
      to: [e.to.name ? e.to : { email: e.to.email }],
      ...(e.replyTo ? { replyTo: { email: e.replyTo } } : {}),
      subject: e.subject,
      htmlContent: emailHtml(e.text, e.unsubscribeUrl),
      textContent: e.unsubscribeUrl ? `${e.text}\n\nUnsubscribe: ${e.unsubscribeUrl}` : e.text,
      headers,
      ...(e.attachment ? { attachment: [e.attachment] } : {}),
    }),
  });
  if (!res.messageId) throw new NoAnswerError("The email service returned no message id");
  return res.messageId;
}

export const listEmailSenders = async () =>
  (await call<{ senders?: { name: string; email: string; active: boolean }[] }>("/senders")).senders ?? [];

// ─── Unsubscribe links ──────────────────────────────────────────────────────
// The link carries the message id and a signature, never the person's address.

const sign = (id: string) =>
  createHmac("sha256", process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "").update(`unsubscribe:${id}`).digest("base64url").slice(0, 32);

export function unsubscribeUrl(messageId: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
  return `${base}/unsubscribe/${messageId}-${sign(messageId)}`;
}

export function readUnsubscribeToken(token: string): string | null {
  const id = token.slice(0, 24);
  const given = Buffer.from(token.slice(25));
  if (!/^[0-9a-f]{24}$/.test(id) || !(process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET)) return null;
  const expected = Buffer.from(sign(id));
  return given.length === expected.length && timingSafeEqual(given, expected) ? id : null;
}
