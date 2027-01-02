import { describe, expect, it } from "vitest";
import { CAMPAIGN_STATES, campaignStateFilter, campaignStateOf } from "./campaign-state";

const NOW = Date.UTC(2027, 0, 2, 6);

/** Reads the few operators the filter uses, the way the database does. */
function matches(filter: Record<string, unknown>, row: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([field, want]) => {
    const has = row[field];
    if (typeof want !== "object" || want === null) return has === want;
    return Object.entries(want).every(([op, v]) => {
      if (op === "$in") return (v as unknown[]).includes(has);
      if (op === "$nin") return !(v as unknown[]).includes(has);
      if (op === "$gt") return (has as Date) > (v as Date);
      if (op === "$lte") return (has as Date) <= (v as Date);
      throw new Error(`Unknown operator ${op}`);
    });
  });
}

describe("bulk message state", () => {
  it("puts every bulk message under exactly the tab its label says", () => {
    const rows = ["ACTIVE", "PAUSED", "CANCELLED"].flatMap((status) =>
      [0, 3].flatMap((waiting) => [-1, 0, 1].map((h) => ({ _id: `${status}-${waiting}-${h}`, status, waiting, scheduledAt: new Date(NOW + h * 3_600_000) })))
    );
    const ids = rows.filter((r) => r.waiting).map((r) => r._id);
    for (const row of rows) {
      const tabs = CAMPAIGN_STATES.filter((s) => matches(campaignStateFilter(s, ids, NOW), row));
      expect(tabs, row._id).toEqual([campaignStateOf(row, NOW)]);
    }
  });
});
