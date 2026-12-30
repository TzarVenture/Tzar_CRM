import { NextResponse } from "next/server";
import { z } from "zod";
import MessagingAccount from "@/models/MessagingAccount";
import { ComposeError } from "@/lib/messaging/compose";
import { getProfile, updateProfile, uploadSample } from "@/lib/messaging/graph";
import { messagingRoute } from "@/lib/messaging/route";
import { matchesType } from "@/lib/messaging/uploads";

const VERTICALS = ["OTHER", "EDU", "PROF_SERVICES", "RETAIL", "EVENT_PLAN", "ENTERTAIN", "APPAREL"] as const;
const web = z.union([z.literal(""), z.url({ protocol: /^https?$/, message: "Website must start with https://" }).max(256)]);
const Profile = z.object({
  about: z.string().trim().max(139, "About can have up to 139 characters"),
  description: z.string().trim().max(512, "Description can have up to 512 characters"),
  address: z.string().trim().max(256, "Address can have up to 256 characters"),
  email: z.union([z.literal(""), z.email("Enter a valid email address").max(128)]),
  website1: web,
  website2: web,
  vertical: z.enum(VERTICALS),
});

async function whatsappSender(id: string) {
  const sender = await MessagingAccount.findOne({ _id: id, channel: "WHATSAPP" });
  if (!sender) throw new ComposeError("This number is no longer connected");
  return sender;
}

export const GET = messagingRoute<{ id: string }>("owner", async (_req, _person, { id }) => {
  const sender = await whatsappSender(id);
  return NextResponse.json({ profile: await getProfile(sender.phoneNumberId!) });
});

/** Updates what customers see on the number's WhatsApp profile, including the logo. */
export const POST = messagingRoute<{ id: string }>("owner", async (req, _person, { id }) => {
  const sender = await whatsappSender(id);
  const form = await req.formData();
  const p = Profile.parse(Object.fromEntries([...form.entries()].filter(([k]) => k !== "logo")));
  const body: Record<string, unknown> = {
    description: p.description,
    address: p.address,
    email: p.email,
    websites: [p.website1, p.website2].filter(Boolean),
    vertical: p.vertical,
  };
  // Meta refuses an empty About, so an empty box leaves it as it was
  if (p.about) body.about = p.about;
  const logo = form.get("logo");
  if (logo instanceof File && logo.size) {
    const bytes = Buffer.from(await logo.arrayBuffer());
    if (!["image/jpeg", "image/png"].includes(logo.type) || !matchesType(bytes, logo.type)) throw new ComposeError("The logo must be a JPG or PNG picture");
    if (bytes.length > 4 * 1024 * 1024) throw new ComposeError("The logo must be smaller than 4 MB");
    body.profile_picture_handle = await uploadSample(bytes, logo.type, "logo");
  }
  await updateProfile(sender.phoneNumberId!, body);
  return NextResponse.json({ profile: await getProfile(sender.phoneNumberId!) });
});
