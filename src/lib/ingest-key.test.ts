import { describe, expect, it } from "vitest";
import { matchIngestKey } from "./ingest-key";

describe("matchIngestKey", () => {
  it("accepts the current key", () => expect(matchIngestKey("new", "new", "old")).toBe("current"));
  it("accepts the old key while it is still configured", () => expect(matchIngestKey("old", "new", "old")).toBe("old"));
  it("rejects the old key once it is removed", () => expect(matchIngestKey("old", "new", "")).toBeNull());
  it("rejects wrong and missing keys", () => {
    expect(matchIngestKey("bad", "new", "old")).toBeNull();
    expect(matchIngestKey(null, "new", "old")).toBeNull();
    expect(matchIngestKey("", "", "")).toBeNull();
  });
  it("rejects everything when no key is configured", () => expect(matchIngestKey("x", "", "")).toBeNull());
});
