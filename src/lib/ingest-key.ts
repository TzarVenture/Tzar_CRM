import { createHash, timingSafeEqual } from "crypto";

export type IngestKeyMatch = "current" | "old" | null;

const digest = (s: string) => createHash("sha256").update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/**
 * Checks the x-tzar-api-key header sent by the brand websites.
 * TZAR_INGEST_API_KEY_OLD is only for changing the key without losing leads: set it to the
 * previous key until every website sends the new one, then remove it.
 */
export function matchIngestKey(
  supplied: string | null,
  current = process.env.TZAR_INGEST_API_KEY,
  old = process.env.TZAR_INGEST_API_KEY_OLD
): IngestKeyMatch {
  if (!supplied) return null;
  if (current && same(supplied, current)) return "current";
  if (old && same(supplied, old)) return "old";
  return null;
}
