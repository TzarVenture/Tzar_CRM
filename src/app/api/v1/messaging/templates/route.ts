import { NextResponse } from "next/server";
import { z } from "zod";
import WhatsAppTemplate from "@/models/WhatsAppTemplate";
import MessagingUpload from "@/models/MessagingUpload";
import MessagingAccount from "@/models/MessagingAccount";
import { accountFor, ComposeError } from "@/lib/messaging/compose";
import { createTemplate, uploadSample } from "@/lib/messaging/graph";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";
import { parseTemplate } from "@/lib/messaging/template";
import { syncTemplates } from "@/lib/messaging/template-sync";
import { dropParts, readUpload } from "@/lib/messaging/uploads";

/** ?business=tzar. One-to-one senders need the list too, so inbox access is enough to read it. */
export const GET = messagingRoute("messages.inbox", async (req, person) => {
  const business = new URL(req.url).searchParams.get("business");
  requireBrand(person, business);
  const account = await MessagingAccount.findOne({ channel: "WHATSAPP", business, isActive: true } as object).lean();
  if (!account) return NextResponse.json({ connected: false, templates: [] });
  const templates = await WhatsAppTemplate.find({ wabaId: account.wabaId }).sort({ name: 1, language: 1 }).lean();
  return NextResponse.json({
    connected: true,
    templates: templates.map((t) => ({
      id: String(t._id),
      name: t.name,
      language: t.language,
      category: t.category,
      status: t.status,
      rejectedReason: t.rejectedReason,
      ...parseTemplate(t.components),
    })),
  });
});

const Create = z.object({
  business: z.string(),
  name: z.string().trim().regex(/^[a-z0-9_]{1,512}$/, "The name can only have small letters, numbers and underscores"),
  language: z.enum(["en", "en_US", "en_GB", "hi", "mr", "gu"]),
  category: z.enum(["MARKETING", "UTILITY"]),
  header: z.enum(["none", "image", "video", "document"]),
  uploadId: z.string().optional(),
  body: z.string().trim().min(1, "Write the message").max(1024, "The message can have up to 1,024 characters"),
  examples: z.array(z.string().trim()),
  footer: z.string().trim().max(60, "The footer can have up to 60 characters").optional(),
  quickReplies: z.array(z.string().trim().min(1).max(25, "A button can have up to 25 characters")).max(3),
});

export const POST = messagingRoute("messages.bulk", async (req, person) => {
  const input = Create.parse(await req.json());
  requireBrand(person, input.business);
  const account = await accountFor("WHATSAPP", input.business);

  const used = [...new Set([...input.body.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)].map((m) => m[1]))];
  if (used.some((v, i) => v !== String(i + 1))) throw new ComposeError("Number the blanks in order: {{1}}, {{2}}, {{3}}");
  if (/^\s*\{\{|\}\}\s*$/.test(input.body)) throw new ComposeError("Meta does not accept a message that starts or ends with a blank. Add some words around it");
  const examples = input.examples.slice(0, used.length);
  if (examples.length < used.length || examples.some((e) => !e)) throw new ComposeError("Give an example for every blank");

  const components: Record<string, unknown>[] = [];
  if (input.header !== "none") {
    const upload = input.uploadId ? await MessagingUpload.findById(input.uploadId) : null;
    if (!upload?.ready || upload.type !== input.header) throw new ComposeError("Add a sample file for the header");
    const handle = await uploadSample(await readUpload(upload), upload.mimeType, upload.fileName);
    await dropParts(upload._id);
    components.push({ type: "HEADER", format: input.header.toUpperCase(), example: { header_handle: [handle] } });
  }
  components.push({ type: "BODY", text: input.body, ...(used.length ? { example: { body_text: [examples] } } : {}) });
  if (input.footer) components.push({ type: "FOOTER", text: input.footer });
  if (input.quickReplies.length) components.push({ type: "BUTTONS", buttons: input.quickReplies.map((text) => ({ type: "QUICK_REPLY", text })) });

  await createTemplate(account.wabaId!, { name: input.name, language: input.language, category: input.category, parameter_format: "POSITIONAL", components });
  await syncTemplates(account.wabaId!);
  return NextResponse.json({ ok: true }, { status: 201 });
});
