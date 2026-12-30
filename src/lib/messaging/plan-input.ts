import "server-only";
import { z } from "zod";
import type { IMessagingAccount } from "@/models/MessagingAccount";
import { prepareDraft } from "./compose";
import { variableSchema } from "./schemas";

export const planSchema = z.object({
  name: z.string().trim().min(2, "Give the plan a name").max(80, "The name can have up to 80 characters"),
  business: z.enum(["tzar", "adshalaa", "crownleaf", "titepo"]),
  channel: z.enum(["WHATSAPP", "EMAIL"]),
  autoStart: z.boolean(),
  isActive: z.boolean(),
  steps: z
    .array(
      z.object({
        afterHours: z.number().min(0).max(24 * 180, "A step can wait up to 180 days"),
        templateName: z.string().optional(),
        templateLanguage: z.string().optional(),
        variables: z.array(variableSchema).optional(),
        fileLink: z.string().max(2000).optional(),
        fileType: z.enum(["image", "video", "document"]).optional(),
        subject: z.string().max(200).optional(),
        body: z.string().max(20_000).optional(),
      })
    )
    .min(1, "Add at least one message")
    .max(10, "A plan can have up to 10 messages")
    .refine((s) => s.every((x, i) => i === 0 || x.afterHours > s[i - 1].afterHours), "Each message must go out later than the one before it"),
});
export type PlanInput = z.infer<typeof planSchema>;

/** Tries every step on a made-up lead, so a mistake shows up when saving and not when a real person is due a message. */
export async function checkSteps(account: IMessagingAccount, plan: PlanInput): Promise<void> {
  for (const step of plan.steps) {
    const render = await prepareDraft(account, { ...step, text: step.body });
    render({ fullName: "Asha Rao", business: plan.business });
  }
}
