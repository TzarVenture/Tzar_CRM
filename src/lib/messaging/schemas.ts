import { z } from "zod";

export const variableSchema = z.object({ key: z.string().max(80), source: z.string().max(40), text: z.string().max(500) });

export const draftSchema = z.object({
  templateName: z.string().max(512).optional(),
  templateLanguage: z.string().max(10).optional(),
  variables: z.array(variableSchema).max(30).optional(),
  text: z.string().max(20_000, "This message is too long").optional(),
  subject: z.string().max(200, "The subject can have up to 200 characters").optional(),
  uploadId: z.string().max(40).optional(),
  fileLink: z.string().max(2000).optional(),
  fileType: z.enum(["image", "video", "document"]).optional(),
});

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
export const dueAtSchema = z.iso
  .datetime({ offset: true, message: "Pick a valid date and time" })
  .transform((s) => new Date(s))
  .refine((d) => d.getTime() > Date.now() - 60_000, "Pick a time in the future")
  .refine((d) => d.getTime() < Date.now() + YEAR_MS, "Pick a time within the next year");
