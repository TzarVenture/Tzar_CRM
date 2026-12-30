import { describe, expect, it } from "vitest";
import { readWebhook } from "./webhook";
import { emailFailure, whatsappFailure } from "./errors";

const wrap = (...values: object[]) => ({ entry: [{ changes: values.map((value) => ({ field: "messages", value })) }] });
const metadata = { phone_number_id: "PN1" };

describe("reading WhatsApp webhooks", () => {
  it("reads every message and status, not just the first", () => {
    const events = readWebhook({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata,
                contacts: [
                  { wa_id: "919800000001", profile: { name: "Asha" } },
                  { wa_id: "919800000002", profile: { name: "Ravi" } },
                ],
                messages: [
                  { id: "a", from: "919800000001", timestamp: "1700000000", type: "text", text: { body: "Hi" } },
                  { id: "b", from: "919800000002", timestamp: "1700000001", type: "text", text: { body: "Price?" } },
                ],
              },
            },
          ],
        },
        { changes: [{ field: "messages", value: { metadata: { phone_number_id: "PN2" }, statuses: [{ id: "c", status: "read", biz_opaque_callback_data: "ref1" }] } }] },
      ],
    });
    expect(events).toHaveLength(3);
    expect(events[1]).toMatchObject({ from: "919800000002", name: "Ravi", text: "Price?" });
    expect(events[2]).toMatchObject({ type: "status", phoneNumberId: "PN2", ref: "ref1", status: "READ" });
  });

  it("reads photos, videos and PDFs, with or without a caption", () => {
    const m = (type: string, part: object) => ({ id: type, from: "919800000001", type, [type]: part });
    const [img, vid, doc] = readWebhook(
      wrap({ metadata, messages: [m("image", { id: "1", mime_type: "image/jpeg" }), m("video", { id: "2", caption: "Look" }), m("document", { id: "3", filename: "Brief.pdf" })] })
    );
    expect(img).toMatchObject({ kind: "image", text: "", media: { type: "image", id: "1", mimeType: "image/jpeg" } });
    expect(vid).toMatchObject({ kind: "video", text: "Look" });
    expect(doc).toMatchObject({ kind: "document", media: { fileName: "Brief.pdf" } });
  });

  it("copes with people whose phone number is hidden", () => {
    const [e] = readWebhook(
      wrap({ metadata, contacts: [{ user_id: "IN.77", profile: { username: "asha.r" } }], messages: [{ id: "a", from_user_id: "IN.77", type: "text", text: { body: "Hello" } }] })
    );
    expect(e).toMatchObject({ from: "uid:IN.77", userId: "IN.77", name: "asha.r" });
  });

  it("passes on failures, marketing opt-outs and template decisions", () => {
    const events = readWebhook({
      entry: [
        {
          changes: [
            { field: "messages", value: { metadata, statuses: [{ id: "x", status: "failed", errors: [{ code: 131026, title: "Undeliverable" }] }] } },
            { field: "user_preferences", value: { metadata, user_preferences: [{ wa_id: "919800000001", category: "marketing_messages", value: "stop" }] } },
            { field: "message_template_status_update", value: { event: "REJECTED", message_template_id: 55, reason: "INVALID_FORMAT" } },
          ],
        },
      ],
    });
    expect(events).toMatchObject([
      { status: "FAILED", errorCode: 131026, errorMessage: "Undeliverable" },
      { type: "preference", contactKey: "919800000001", stop: true },
      { type: "template", metaId: "55", status: "REJECTED", reason: "INVALID_FORMAT" },
    ]);
  });

  it("survives nonsense", () => {
    for (const bad of [null, 5, {}, { entry: "x" }, { entry: [{ changes: [{}] }] }, wrap({ metadata, messages: [{ type: "reaction", id: "r", from: "1" }, {}] })]) {
      expect(readWebhook(bad)).toEqual([]);
    }
  });
});

describe("what a refusal means", () => {
  it("separates one bad number from a problem with the whole account", () => {
    expect(whatsappFailure(131026).scope).toBe("message");
    expect(whatsappFailure(132015).scope).toBe("content");
    expect(whatsappFailure(131042).scope).toBe("account");
    expect(whatsappFailure(130429).scope).toBe("retry");
    expect(whatsappFailure(210).scope).toBe("account");
    expect(whatsappFailure(999999, "Odd")).toEqual({ scope: "message", reason: "WhatsApp refused the message: Odd" });
    expect(emailFailure(429).scope).toBe("retry");
    expect(emailFailure(401).scope).toBe("account");
    expect(emailFailure(400, "Sender is not valid").scope).toBe("account");
    expect(emailFailure(400, "email is not valid").scope).toBe("message");
  });
});
