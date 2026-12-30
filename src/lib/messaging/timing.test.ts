import { describe, expect, it } from "vitest";
import { followUpTime } from "./timing";

const ist = (s: string) => new Date(`${s}+05:30`);

describe("follow-up times", () => {
  it("keeps daytime messages where they are", () => {
    expect(followUpTime(ist("2026-12-29T11:00:00"), 24)).toEqual(ist("2026-12-30T11:00:00"));
  });
  it("moves night-time messages to 9 am", () => {
    expect(followUpTime(ist("2026-12-29T22:30:00"), 24)).toEqual(ist("2026-12-31T09:00:00"));
    expect(followUpTime(ist("2026-12-29T03:00:00"), 24)).toEqual(ist("2026-12-30T09:00:00"));
    expect(followUpTime(ist("2026-12-29T19:00:00"), 1)).toEqual(ist("2026-12-30T09:00:00"));
  });
  it("sends an immediate step immediately", () => {
    expect(followUpTime(ist("2026-12-29T23:00:00"), 0)).toEqual(ist("2026-12-29T23:00:00"));
  });
});
