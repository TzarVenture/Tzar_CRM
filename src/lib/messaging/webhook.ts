import type { MediaType, MessageKind } from "@/models/Message";

/** Turns a WhatsApp webhook into a flat list of events. One request can carry many numbers, people and messages. */

export interface InboundEvent {
  type: "message";
  phoneNumberId: string;
  id: string;
  /** Phone digits, or "uid:..." when WhatsApp hides the number. */
  from: string;
  userId?: string;
  name: string;
  at: Date;
  kind: MessageKind;
  text: string;
  media?: { type: MediaType; id: string; mimeType?: string; fileName?: string };
}
export interface StatusEvent {
  type: "status";
  phoneNumberId: string;
  id: string;
  /** Our own message id, which we attached when sending. */
  ref?: string;
  status: "SENT" | "DELIVERED" | "READ" | "FAILED";
  at: Date;
  errorCode?: number;
  errorMessage?: string;
}
export interface PreferenceEvent {
  type: "preference";
  contactKey: string;
  stop: boolean;
}
export interface TemplateEvent {
  type: "template";
  metaId: string;
  status: string;
  reason?: string;
}
export type WebhookEvent = InboundEvent | StatusEvent | PreferenceEvent | TemplateEvent;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const when = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date();
};

const MEDIA: Record<string, MediaType> = { image: "image", sticker: "image", video: "video", document: "document", audio: "audio", voice: "audio" };

function readContent(m: Obj): Pick<InboundEvent, "kind" | "text" | "media"> {
  const type = str(m.type);
  const part = obj(m[type]);
  const media = MEDIA[type];
  if (media) {
    return {
      kind: media,
      text: str(part.caption),
      media: { type: media, id: str(part.id), mimeType: str(part.mime_type) || undefined, fileName: str(part.filename) || undefined },
    };
  }
  switch (type) {
    case "text":
      return { kind: "text", text: str(part.body) };
    case "button":
      return { kind: "text", text: str(part.text) };
    case "interactive":
      return { kind: "text", text: str(obj(part.button_reply).title) || str(obj(part.list_reply).title) || "Answered a form" };
    case "location": {
      const place = [str(part.name), str(part.address)].filter(Boolean).join(", ");
      return { kind: "other", text: `Shared a location: ${place || `${str(part.latitude)}, ${str(part.longitude)}`}` };
    }
    case "contacts":
      return { kind: "other", text: "Shared a contact card" };
    default:
      return { kind: "other", text: "Sent something WhatsApp does not pass on to the CRM" };
  }
}

export function readWebhook(body: unknown): WebhookEvent[] {
  const events: WebhookEvent[] = [];
  for (const entry of arr(obj(body).entry)) {
    for (const change of arr(entry.changes)) {
      const value = obj(change.value);
      const phoneNumberId = str(obj(value.metadata).phone_number_id);

      if (str(change.field) === "message_template_status_update") {
        const reason = str(obj(value.rejection_info).reason) || str(value.reason);
        events.push({
          type: "template",
          metaId: str(value.message_template_id),
          status: str(value.event),
          reason: reason && reason !== "NONE" ? reason : undefined,
        });
        continue;
      }

      for (const p of arr(value.user_preferences)) {
        const key = str(p.wa_id) || (str(p.user_id) ? `uid:${str(p.user_id)}` : "");
        if (key && str(p.category) === "marketing_messages") events.push({ type: "preference", contactKey: key, stop: str(p.value) === "stop" });
      }

      const contacts = arr(value.contacts);
      for (const m of arr(value.messages)) {
        const type = str(m.type);
        // A reaction or a system notice is not something to answer
        if (type === "reaction" || type === "system") continue;
        const userId = str(m.from_user_id) || undefined;
        const phone = str(m.from).replace(/\D/g, "");
        const from = phone || (userId ? `uid:${userId}` : "");
        if (!from || !str(m.id)) continue;
        const contact =
          contacts.find((c) => (phone && str(c.wa_id) === phone) || (userId && str(c.user_id) === userId)) ??
          (contacts.length === 1 ? contacts[0] : {});
        const profile = obj(obj(contact).profile);
        events.push({
          type: "message",
          phoneNumberId,
          id: str(m.id),
          from,
          userId,
          name: str(profile.name) || str(profile.username),
          at: when(m.timestamp),
          ...readContent(m),
        });
      }

      for (const s of arr(value.statuses)) {
        const status = str(s.status).toUpperCase();
        // "played" is a voice note that was listened to
        const mapped = status === "PLAYED" ? "READ" : status;
        if (!["SENT", "DELIVERED", "READ", "FAILED"].includes(mapped)) continue;
        const error = arr(s.errors)[0];
        events.push({
          type: "status",
          phoneNumberId,
          id: str(s.id),
          ref: str(s.biz_opaque_callback_data) || undefined,
          status: mapped as StatusEvent["status"],
          at: when(s.timestamp),
          errorCode: error ? Number(error.code) || undefined : undefined,
          errorMessage: error ? str(error.message) || str(error.title) : undefined,
        });
      }
    }
  }
  return events;
}
