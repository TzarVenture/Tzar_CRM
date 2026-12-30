import { NextResponse } from "next/server";
import { z } from "zod";
import MessagingUpload from "@/models/MessagingUpload";
import { accountFor, ComposeError } from "@/lib/messaging/compose";
import { FILE_RULES } from "@/lib/messaging/graph";
import { messagingRoute, requireBrand } from "@/lib/messaging/route";
import { PART_SIZE } from "@/lib/messaging/uploads";

const KEEP_MS = 48 * 60 * 60 * 1000;
/** The database is small. Files only pass through, so refuse new ones if something is holding too many. */
const MAX_WAITING = 120 * 1024 * 1024;

const Start = z.object({
  business: z.string(),
  channel: z.enum(["WHATSAPP", "EMAIL"]),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string(),
  size: z.number().int().positive(),
});

export const POST = messagingRoute("messages.inbox", async (req, person) => {
  const input = Start.parse(await req.json());
  requireBrand(person, input.business);
  const account = await accountFor(input.channel, input.business);
  const rule = FILE_RULES[input.mimeType];
  if (!rule) throw new ComposeError("Attach a JPG or PNG photo, an MP4 video or a PDF");
  // Email providers reject large messages, whatever the file type
  const max = input.channel === "EMAIL" ? Math.min(rule.max, 10 * 1024 * 1024) : rule.max;
  if (input.size > max) throw new ComposeError(`This file is too large. The limit is ${max / 1024 / 1024} MB`);
  const [waiting] = await MessagingUpload.aggregate<{ total: number }>([
    { $match: { metaMediaId: { $exists: false }, expiresAt: { $gt: new Date() } } },
    { $group: { _id: null, total: { $sum: "$size" } } },
  ]);
  if ((waiting?.total ?? 0) + input.size > MAX_WAITING) throw new ComposeError("Too many files are waiting to be sent. Try again later, or use a link");

  const upload = await MessagingUpload.create({
    fileName: input.fileName.replace(/[\\/\r\n"]/g, "_"),
    mimeType: input.mimeType,
    type: rule.type,
    size: input.size,
    parts: Math.ceil(input.size / PART_SIZE),
    accountId: account._id,
    createdBy: person.id,
    expiresAt: new Date(Date.now() + KEEP_MS),
  });
  return NextResponse.json({ id: String(upload._id), partSize: PART_SIZE, parts: upload.parts }, { status: 201 });
});
