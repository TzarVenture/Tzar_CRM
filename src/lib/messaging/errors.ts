/**
 * What to do when WhatsApp says no. Based on Meta's error code list (checked December 2026).
 *  retry    temporary: wait and try this message again
 *  message  only this message or person is affected
 *  content  the template or file is wrong, so everyone else in the same campaign would fail too
 *  account  the number, token or bill is the problem: stop everything from this sender
 */
export type FailureScope = "retry" | "message" | "content" | "account";
export interface Failure {
  scope: FailureScope;
  reason: string;
}

const RULES: Record<number, Failure> = {
  4: { scope: "retry", reason: "WhatsApp is limiting how fast we can send" },
  80007: { scope: "retry", reason: "WhatsApp is limiting how fast we can send" },
  130429: { scope: "retry", reason: "WhatsApp is limiting how fast we can send" },
  131000: { scope: "retry", reason: "WhatsApp had an unknown problem" },
  131016: { scope: "retry", reason: "WhatsApp is temporarily unavailable" },
  131056: { scope: "retry", reason: "Too many messages to this person in a short time" },
  131057: { scope: "retry", reason: "The WhatsApp account is in maintenance" },
  133004: { scope: "retry", reason: "WhatsApp is temporarily unavailable" },
  134101: { scope: "retry", reason: "The template is still being set up by Meta" },

  130403: { scope: "message", reason: "This person has blocked the number" },
  130472: { scope: "message", reason: "WhatsApp did not deliver this marketing message (Meta experiment)" },
  130497: { scope: "message", reason: "WhatsApp does not allow messages to this country" },
  131021: { scope: "message", reason: "The number is the same as the sender's" },
  131026: { scope: "message", reason: "Could not be delivered. The number may not be on WhatsApp" },
  131047: { scope: "message", reason: "More than 24 hours since they last wrote. Send a template instead" },
  131049: { scope: "message", reason: "WhatsApp held this back: the person has had too many marketing messages lately" },
  131050: { scope: "message", reason: "This person has stopped marketing messages from us" },
  131062: { scope: "message", reason: "This person cannot be reached without a phone number" },

  131008: { scope: "content", reason: "Some details are missing from the message" },
  131009: { scope: "message", reason: "WhatsApp did not accept a detail in the message" },
  131051: { scope: "content", reason: "WhatsApp does not support this type of message" },
  131052: { scope: "content", reason: "WhatsApp could not open the file" },
  131053: { scope: "content", reason: "WhatsApp could not use the file. Check its type and size" },
  132000: { scope: "content", reason: "The template details do not match the approved template" },
  132001: { scope: "content", reason: "The template does not exist or is not approved yet" },
  132005: { scope: "message", reason: "The message is too long once the details are filled in" },
  132007: { scope: "content", reason: "The template breaks WhatsApp's content rules" },
  132012: { scope: "content", reason: "The template details are in the wrong format" },
  132015: { scope: "content", reason: "Meta has paused this template because of low quality" },
  132016: { scope: "content", reason: "Meta has disabled this template" },
  132018: { scope: "content", reason: "The template details do not match the approved template" },
  131055: { scope: "content", reason: "This type of template cannot be sent this way" },
  131063: { scope: "content", reason: "Marketing templates are switched off for this account" },

  0: { scope: "account", reason: "The WhatsApp connection needs to be renewed" },
  10: { scope: "account", reason: "The WhatsApp access token does not have permission to send" },
  131005: { scope: "account", reason: "The WhatsApp access token does not have permission to send" },
  190: { scope: "account", reason: "The WhatsApp access token is missing or has expired" },
  368: { scope: "account", reason: "Meta has temporarily blocked this account for breaking its rules" },
  131031: { scope: "account", reason: "Meta has restricted this WhatsApp account" },
  131042: { scope: "account", reason: "There is a payment problem on the WhatsApp account" },
  131045: { scope: "account", reason: "The number is not registered for sending" },
  131048: { scope: "account", reason: "Meta has limited this number because too many people reported or blocked it" },
  131064: { scope: "account", reason: "Meta has temporarily limited this account's templates" },
  133010: { scope: "account", reason: "The number is not registered for sending" },
  134011: { scope: "account", reason: "WhatsApp payment terms have not been accepted" },
};

export function whatsappFailure(code: number, message?: string): Failure {
  const known = RULES[code];
  if (known) return known;
  if (code >= 200 && code <= 299) return { scope: "account", reason: "The WhatsApp access token does not have permission to send" };
  return { scope: "message", reason: message ? `WhatsApp refused the message: ${message}` : "WhatsApp refused the message" };
}

export function emailFailure(httpStatus: number, message?: string): Failure {
  if (httpStatus === 429) return { scope: "retry", reason: "The email service is limiting how fast we can send" };
  if (httpStatus === 401 || httpStatus === 403) return { scope: "account", reason: "The email service key is missing or not accepted" };
  if (httpStatus === 402) return { scope: "account", reason: "The email service has no sending credit left" };
  if (/sender/i.test(message ?? "")) return { scope: "account", reason: "The sender address is not verified with the email service" };
  return { scope: "message", reason: message ? `The email service refused it: ${message}` : "The email service refused it" };
}

/** Wait before the next try: 1, 4, then 15 minutes. After that the message is marked failed. */
export const RETRY_MINUTES = [1, 4, 15];
