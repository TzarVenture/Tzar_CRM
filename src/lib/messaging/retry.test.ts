import { beforeEach, describe, expect, it, vi } from "vitest";

const exists = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/models/MessagingUpload", () => ({ UploadPart: { exists: (q: unknown) => exists(q) } }));
import { retryProblem } from "./retry";

const file = { type: "document", uploadId: "u1" } as never;

describe("sending a failed message again", () => {
  beforeEach(() => exists.mockReset().mockResolvedValue(null));

  it("is refused when the address does not work", async () => {
    expect(await retryProblem({ channel: "EMAIL", errorCode: "hard_bounce" })).toMatch(/Correct the email address/);
  });
  it("is refused when the attachment has already been deleted", async () => {
    expect(await retryProblem({ channel: "EMAIL", errorCode: "soft_bounce", attachment: file })).toMatch(/attach it again/);
  });
  it("is allowed while the attachment is still here, and for WhatsApp", async () => {
    exists.mockResolvedValue({ _id: "p1" });
    expect(await retryProblem({ channel: "EMAIL", errorCode: "soft_bounce", attachment: file })).toBeUndefined();
    expect(await retryProblem({ channel: "EMAIL", errorCode: "soft_bounce" })).toBeUndefined();
    expect(await retryProblem({ channel: "WHATSAPP", errorCode: "131042", attachment: file })).toBeUndefined();
  });
});
