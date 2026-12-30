import "server-only";
import type { MediaType } from "@/models/Message";

/**
 * The only place that talks to Meta's WhatsApp Cloud API.
 * META_GRAPH_URL exists so tests can point at a stand-in server.
 */
const BASE = () => process.env.META_GRAPH_URL || "https://graph.facebook.com";
const VERSION = () => process.env.META_GRAPH_VERSION || "v27.0";
const TIMEOUT_MS = 25_000;

export function whatsappToken(): string {
  return process.env.WHATSAPP_TOKEN || process.env.WHATSAPP_PERMANENT_ACCESS_TOKEN || process.env.WHATSAPP_ACCESS_TOKEN || "";
}

/** WhatsApp can have its own Meta app, apart from the one that brings in Facebook leads. */
export const whatsappAppId = () => process.env.WHATSAPP_APP_ID || process.env.META_APP_ID || "";
export const whatsappAppSecret = () => process.env.WHATSAPP_APP_SECRET || process.env.META_APP_SECRET;

/** Meta answered and said no. */
export class GraphError extends Error {
  constructor(
    message: string,
    readonly code: number,
    readonly httpStatus: number,
    readonly detail?: string
  ) {
    super(message);
    this.name = "GraphError";
  }
}

/** No usable answer came back, so the request may or may not have gone through. */
export class NoAnswerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoAnswerError";
  }
}

interface MetaErrorBody {
  error?: { message?: string; code?: number; error_user_msg?: string; error_data?: { details?: string } };
}

async function call<T>(path: string, init: RequestInit = {}, timeout = TIMEOUT_MS): Promise<T> {
  const token = whatsappToken();
  if (!token) throw new GraphError("The WhatsApp access token is not set on the server", 190, 0);
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${BASE()}/${VERSION()}/${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...init.headers },
      signal: AbortSignal.timeout(timeout),
      cache: "no-store",
    });
    text = await res.text();
  } catch (err) {
    throw new NoAnswerError(err instanceof Error ? err.message : "No answer from Meta");
  }
  let body: (T & MetaErrorBody) | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    // handled below
  }
  if (body?.error) {
    const e = body.error;
    // A server fault with no exact reason (0, 1 and 2 only mean "unknown" or "try later") does not prove the request failed
    if (res.status >= 500 && (e.code === undefined || e.code <= 2)) throw new NoAnswerError(e.message || `Meta answered with status ${res.status}`);
    throw new GraphError(e.message || "Meta refused the request", e.code ?? -1, res.status, e.error_user_msg || e.error_data?.details);
  }
  if (!res.ok || !body) throw new NoAnswerError(`Meta answered with status ${res.status}`);
  return body;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// ─── Sending ────────────────────────────────────────────────────────────────

/** `to` is a phone number in digits, or "uid:..." for people whose phone number WhatsApp hides. */
export async function sendWhatsApp(phoneNumberId: string, to: string, ref: string, content: Record<string, unknown>): Promise<string> {
  const recipient = to.startsWith("uid:") ? { recipient: to.slice(4) } : { to };
  const res = await call<{ messages?: { id: string }[] }>(
    `${phoneNumberId}/messages`,
    json({ messaging_product: "whatsapp", recipient_type: "individual", ...recipient, ...content, biz_opaque_callback_data: ref })
  );
  const id = res.messages?.[0]?.id;
  if (!id) throw new NoAnswerError("Meta accepted the request but returned no message id");
  return id;
}

export async function markRead(phoneNumberId: string, messageId: string): Promise<void> {
  await call(`${phoneNumberId}/messages`, json({ messaging_product: "whatsapp", status: "read", message_id: messageId }), 8000);
}

// ─── Media ──────────────────────────────────────────────────────────────────

export async function uploadMedia(phoneNumberId: string, file: Buffer, mimeType: string, fileName: string): Promise<string> {
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", mimeType);
  form.set("file", new Blob([new Uint8Array(file)], { type: mimeType }), fileName);
  const res = await call<{ id: string }>(`${phoneNumberId}/media`, { method: "POST", body: form }, 50_000);
  return res.id;
}

/** Meta's download addresses work for five minutes, so a second look or the next part of a video skips the lookup. */
const mediaUrls = new Map<string, { url: string; until: number }>();

async function mediaUrl(mediaId: string, phoneNumberId?: string): Promise<string> {
  const known = mediaUrls.get(mediaId);
  if (known && known.until > Date.now()) return known.url;
  const query = phoneNumberId ? `?phone_number_id=${encodeURIComponent(phoneNumberId)}` : "";
  const { url } = await call<{ url: string }>(`${encodeURIComponent(mediaId)}${query}`);
  const host = new URL(url).hostname;
  const trusted = /(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)$/.test(host) || url.startsWith(BASE());
  if (!trusted) throw new GraphError("Unexpected media address", 0, 0);
  if (mediaUrls.size > 500) mediaUrls.clear();
  mediaUrls.set(mediaId, { url, until: Date.now() + 4 * 60_000 });
  return url;
}

/** Streams a file held by Meta. The download address comes from Meta itself, never from the browser. */
export async function openMedia(mediaId: string, phoneNumberId?: string, range?: string | null): Promise<Response> {
  const url = await mediaUrl(mediaId, phoneNumberId);
  const file = await fetch(url, {
    headers: { Authorization: `Bearer ${whatsappToken()}`, ...(range ? { Range: range } : {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(55_000),
  });
  if (!file.ok) mediaUrls.delete(mediaId);
  return file;
}

/** Template samples and profile pictures go through a different upload that returns a handle. */
export async function uploadSample(file: Buffer, mimeType: string, fileName: string): Promise<string> {
  const appId = whatsappAppId();
  if (!appId) throw new GraphError("WHATSAPP_APP_ID is not set on the server", 0, 0);
  const q = new URLSearchParams({ file_name: fileName, file_length: String(file.length), file_type: mimeType });
  const session = await call<{ id: string }>(`${appId}/uploads?${q}`, { method: "POST" });
  const done = await call<{ h: string }>(
    session.id,
    { method: "POST", headers: { Authorization: `OAuth ${whatsappToken()}`, file_offset: "0" }, body: new Uint8Array(file) },
    50_000
  );
  return done.h;
}

// ─── Templates ──────────────────────────────────────────────────────────────

export interface MetaTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  components: unknown[];
  rejected_reason?: string;
}

export async function listTemplates(wabaId: string): Promise<MetaTemplate[]> {
  const all: MetaTemplate[] = [];
  let after = "";
  for (let page = 0; page < 20; page++) {
    const q = new URLSearchParams({ fields: "id,name,language,category,status,components,rejected_reason", limit: "100" });
    if (after) q.set("after", after);
    const res = await call<{ data: MetaTemplate[]; paging?: { next?: string; cursors?: { after?: string } } }>(`${wabaId}/message_templates?${q}`);
    all.push(...res.data);
    after = res.paging?.next ? (res.paging.cursors?.after ?? "") : "";
    if (!after) break;
  }
  return all;
}

export async function createTemplate(wabaId: string, body: Record<string, unknown>) {
  return call<{ id: string; status: string; category: string }>(`${wabaId}/message_templates`, json(body));
}

export async function deleteTemplate(wabaId: string, name: string, metaId: string) {
  const q = new URLSearchParams({ name, hsm_id: metaId });
  return call<{ success: boolean }>(`${wabaId}/message_templates?${q}`, { method: "DELETE" });
}

// ─── Numbers and business profile ───────────────────────────────────────────

export interface MetaPhone {
  id: string;
  display_phone_number: string;
  verified_name?: string;
  quality_rating?: string;
  name_status?: string;
  status?: string;
  whatsapp_business_manager_messaging_limit?: string;
}
const PHONE_FIELDS = "id,display_phone_number,verified_name,quality_rating,name_status,status,whatsapp_business_manager_messaging_limit";

export const listPhones = async (wabaId: string) =>
  (await call<{ data: MetaPhone[] }>(`${wabaId}/phone_numbers?fields=${PHONE_FIELDS}`)).data;

export const getPhone = (phoneNumberId: string) => call<MetaPhone>(`${phoneNumberId}?fields=${PHONE_FIELDS}`);

/** Lets Meta send this account's messages and delivery reports to the CRM. Safe to repeat. */
export const subscribeWebhooks = (wabaId: string) => call<{ success: boolean }>(`${wabaId}/subscribed_apps`, { method: "POST" });

/** Switches a verified number on for sending. The PIN is the number's two-step PIN; it is passed on and not kept. */
export const registerPhone = (phoneNumberId: string, pin: string) =>
  call<{ success: boolean }>(`${phoneNumberId}/register`, json({ messaging_product: "whatsapp", pin }));

export interface MetaProfile {
  about?: string;
  address?: string;
  description?: string;
  email?: string;
  websites?: string[];
  vertical?: string;
  profile_picture_url?: string;
}

export async function getProfile(phoneNumberId: string): Promise<MetaProfile> {
  const res = await call<{ data: MetaProfile[] }>(
    `${phoneNumberId}/whatsapp_business_profile?fields=about,address,description,email,websites,vertical,profile_picture_url`
  );
  return res.data?.[0] ?? {};
}

export const updateProfile = (phoneNumberId: string, profile: Record<string, unknown>) =>
  call<{ success: boolean }>(`${phoneNumberId}/whatsapp_business_profile`, json({ messaging_product: "whatsapp", ...profile }));

/** Accepts plain file rules in one place: what WhatsApp takes, and how large it may be. */
export const FILE_RULES: Record<string, { type: MediaType; max: number }> = {
  "image/jpeg": { type: "image", max: 5 * 1024 * 1024 },
  "image/png": { type: "image", max: 5 * 1024 * 1024 },
  "video/mp4": { type: "video", max: 16 * 1024 * 1024 },
  "application/pdf": { type: "document", max: 16 * 1024 * 1024 },
};
