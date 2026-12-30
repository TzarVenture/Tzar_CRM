const STOP = new Set(["stop", "unsubscribe", "opt out", "optout", "stop promotions", "remove me", "do not message", "dont message me", "don't message me"]);
const START = new Set(["start", "unstop", "subscribe"]);

/** Only a message that is nothing but the request counts, so "please don't stop the campaign" is not an opt-out. */
export function optOutIntent(text: string | undefined): "stop" | "start" | null {
  const t = (text ?? "").toLowerCase().trim().replace(/[\s.!?]+$/g, "").replace(/\s+/g, " ");
  if (STOP.has(t)) return "stop";
  if (START.has(t)) return "start";
  return null;
}
