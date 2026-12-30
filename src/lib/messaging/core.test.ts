import { describe, expect, it } from "vitest";
import { formatPhone, normaliseEmail, normalisePhone } from "./phone";
import { mayReplace, windowOpen } from "./status";
import { fillText, leadValues, unknownFields, serviceName } from "./personalise";
import { buildTemplate, parseTemplate } from "./template";
import { optOutIntent } from "./optout-words";

const digits = (s: string) => {
  const r = normalisePhone(s);
  return r.ok ? r.digits : null;
};

describe("phone numbers", () => {
  it("adds 91 only to Indian mobiles", () => {
    expect(digits("98765 43210")).toBe("919876543210");
    expect(digits("098765-43210")).toBe("919876543210");
    expect(digits("+91 98765 43210")).toBe("919876543210");
    expect(digits("919876543210")).toBe("919876543210");
    expect(digits("00919876543210")).toBe("919876543210");
  });
  it("keeps foreign numbers that carry a plus sign", () => {
    expect(digits("+44 7911 123456")).toBe("447911123456");
    expect(digits("+1 415 555 2671")).toBe("14155552671");
    expect(digits("+971 50 123 4567")).toBe("971501234567");
  });
  it("refuses to guess", () => {
    for (const bad of ["", "12345", "2212345678", "573001234567", "+91 12345 67890", "+911234", "call me"]) {
      expect(digits(bad), bad).toBeNull();
    }
  });
  it("formats for reading", () => {
    expect(formatPhone("919876543210")).toBe("+91 98765 43210");
    expect(formatPhone("447911123456")).toBe("+447911123456");
  });
  it("rejects made-up and broken email addresses", () => {
    expect(normaliseEmail(" Asha@Example.COM ")).toBe("asha@example.com");
    expect(normaliseEmail("919876543210@whatsapp.inbound")).toBeNull();
    expect(normaliseEmail("asha@example")).toBeNull();
  });
});

describe("delivery status", () => {
  it("never moves backwards", () => {
    expect(mayReplace("SENT", "DELIVERED")).toBe(true);
    expect(mayReplace("READ", "DELIVERED")).toBe(false);
    expect(mayReplace("DELIVERED", "SENT")).toBe(false);
    expect(mayReplace("DELIVERED", "FAILED")).toBe(false);
  });
  it("settles an unconfirmed message when a report arrives", () => {
    expect(mayReplace("UNCONFIRMED", "DELIVERED")).toBe(true);
    expect(mayReplace("UNCONFIRMED", "FAILED")).toBe(true);
  });
  it("leaves cancelled messages alone", () => {
    expect(mayReplace("CANCELLED", "SENT")).toBe(false);
  });
  it("closes the reply window after 24 hours", () => {
    const now = Date.UTC(2026, 11, 29, 12);
    expect(windowOpen(new Date(now - 23.9 * 3600_000), now)).toBe(true);
    expect(windowOpen(new Date(now - 24 * 3600_000), now)).toBe(false);
    expect(windowOpen(undefined, now)).toBe(false);
  });
});

describe("personal details", () => {
  it("fills in what is known and falls back politely", () => {
    const lead = { fullName: "asha rao", interestedServices: ["web-development"], business: "tzar" };
    expect(fillText("Hi {{firstName}}, about {{ service }} in {{city}} - {{brand}}", lead)).toBe(
      "Hi Asha, about web development in your city - Tzar Digital Agency"
    );
    expect(leadValues({ fullName: "Anonymous Lead" }).firstName).toBe("");
    expect(fillText("Hi {{firstName}}", { fullName: "Anonymous Lead" })).toBe("Hi there");
  });
  it("points out names it does not know", () => {
    expect(unknownFields("{{firstName}} {{first_name}} {{x y}}")).toEqual(["first_name", "x y"]);
  });
});

describe("WhatsApp templates", () => {
  const lead = { fullName: "Asha Rao", interestedServices: ["SEO"] };
  const vars = [
    { key: "body:1", source: "firstName", text: "" },
    { key: "body:2", source: "text", text: "Monday\n10 am" },
  ];

  it("fills in positional variables in order", () => {
    const t = parseTemplate([{ type: "BODY", text: "On {{2}}, {{1}}!" }, { type: "FOOTER", text: "Reply STOP to opt out" }]);
    const r = buildTemplate(t, vars, lead);
    expect(r).toEqual({
      ok: true,
      components: [{ type: "body", parameters: [{ type: "text", text: "Asha" }, { type: "text", text: "Monday 10 am" }] }],
      preview: "On Monday 10 am, Asha!\n\nReply STOP to opt out",
    });
  });
  it("sends named variables with their name", () => {
    const t = parseTemplate([{ type: "BODY", text: "Hi {{first_name}}" }]);
    const r = buildTemplate(t, [{ key: "body:first_name", source: "firstName", text: "" }], lead);
    expect(r.ok && r.components).toEqual([{ type: "body", parameters: [{ type: "text", parameter_name: "first_name", text: "Asha" }] }]);
  });
  it("needs the right kind of file for a media header", () => {
    const t = parseTemplate([{ type: "HEADER", format: "DOCUMENT" }, { type: "BODY", text: "Our brochure" }]);
    expect(buildTemplate(t, [], lead)).toEqual({ ok: false, reason: "This template needs a PDF" });
    expect(buildTemplate(t, [], lead, { type: "image", metaMediaId: "1" }).ok).toBe(false);
    const r = buildTemplate(t, [], lead, { type: "document", metaMediaId: "77", fileName: "Brochure.pdf" });
    expect(r.ok && r.components).toEqual([
      { type: "header", parameters: [{ type: "document", document: { id: "77", filename: "Brochure.pdf" } }] },
    ]);
  });
  it("refuses to send with a gap in the text", () => {
    const t = parseTemplate([{ type: "BODY", text: "Hi {{1}} {{2}}" }]);
    expect(buildTemplate(t, [vars[0]], lead)).toEqual({ ok: false, reason: "Fill in {{2}} in the body" });
  });
  it("says when a template cannot be used", () => {
    expect(parseTemplate([{ type: "BODY", text: "x" }, { type: "BUTTONS", buttons: [{ type: "URL", url: "https://a.b/{{1}}" }] }]).unsupported).toBeTruthy();
    expect(parseTemplate([{ type: "HEADER", format: "LOCATION" }, { type: "BODY", text: "x" }]).unsupported).toBeTruthy();
  });
});

describe("opt-out words", () => {
  it("needs the whole message to be the request", () => {
    expect(optOutIntent(" STOP. ")).toBe("stop");
    expect(optOutIntent("Unsubscribe")).toBe("stop");
    expect(optOutIntent("please don't stop the campaign")).toBeNull();
    expect(optOutIntent("Start")).toBe("start");
  });
});

describe("serviceName", () => {
  it.each([
    ["seo-services", "SEO services"],
    ["Shopify E-Commerce Store (50,000 + Inr Shopify)", "Shopify E-Commerce Store"],
    ["Business Website - Wordpress (30000 Inr (business Website) Wordpress)", "Business Website - WordPress"],
    ["Birthday Party (20 - 50 Gifts)", "Birthday Party"],
    ["Search Engine Optimization (SEO)", "Search Engine Optimization (SEO)"],
    ["Admission Inquiry (Graduate)", "admission"],
    ["Strating Price Inr 25,000 Inr +gst For 15 Keywords", ""],
    ["<test Lead: Dummy Data For What Do You Need?> (<test Lead: Dummy>)", ""],
    ["Certification in Advanced Digital Marketing & AI", "Certification in Advanced Digital Marketing & AI"],
  ])("%s", (raw, shown) => expect(serviceName(raw)).toBe(shown));
});
