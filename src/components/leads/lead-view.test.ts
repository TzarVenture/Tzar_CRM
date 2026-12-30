import { describe, expect, it } from "vitest";
import { answersOf, replyOverdue, sourceLabel } from "./lead-view";

describe("what a lead told us", () => {
  it("shows nothing that was not answered", () => {
    expect(answersOf({ business: "adshalaa", adshalaaData: { courseName: "SEO", batch: "" } } as never)).toEqual([{ label: "Course", value: "SEO" }]);
    expect(answersOf({ business: "titepo" })).toEqual([]);
  });

  it("shows the same answer once", () => {
    expect(answersOf({ tzarData: { serviceNeeded: "SEO" }, metaFormFields: [{ label: "Service", value: "seo" }, { label: "City", value: "Pune" }] } as never)).toEqual([
      { label: "Service needed", value: "SEO" },
      { label: "City", value: "Pune" },
    ]);
  });

  it("only calls a first reply overdue while the lead is new", () => {
    const slaDeadline = new Date(Date.now() - 1000);
    expect(replyOverdue({ stageId: "new-lead", slaDeadline })).toBe(true);
    expect(replyOverdue({ stageId: "contacted", slaDeadline })).toBe(false);
    expect(replyOverdue({ stageId: "new-lead" })).toBe(false);
  });

  it("names the source in plain words", () => {
    expect(sourceLabel("META_LEAD_AD")).toBe("Meta lead ad");
    expect(sourceLabel("WHATSAPP_INBOUND")).toBe("WhatsApp inbound");
  });
});
