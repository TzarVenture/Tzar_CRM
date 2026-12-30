import "server-only";
import mongoose from "mongoose";
import { z } from "zod";
import dbConnect from "@/lib/db";
import Lead, { type ILead } from "@/models/Lead";
import Message from "@/models/Message";
import User from "@/models/User";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";
import { normaliseEmail, normalisePhone } from "@/lib/messaging/phone";
import { contactKeyFor, stopFollowUps, type Channel } from "@/lib/messaging/store";
import Conversation from "@/models/Conversation";
import { STAGE_IDS } from "@/lib/leads-query";
import { stageName } from "@/lib/lead-stages";

export class LeadError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface LeadPerson {
  id: string;
  name: string;
  email?: string;
  isAdmin: boolean;
}

/** Checks the login, the pipeline permission and the lead's brand. Every lead screen and change goes through here. */
export async function openLead(id: string): Promise<{ lead: ILead; person: LeadPerson }> {
  const session = await getSession();
  if (!session) throw new LeadError("Please sign in again", 401);
  const { role, permissions, name, email } = session.user;
  if (!can({ role, permissions }, "leads.pipeline")) throw new LeadError("You do not have access to leads", 403);
  await dbConnect();
  const lead = mongoose.isValidObjectId(id) ? await Lead.findById(id) : null;
  if (!lead) throw new LeadError("This lead no longer exists", 404);
  const isAdmin = role === "SUPER_ADMIN" || role === "ADMIN";
  const brands = (session.user as { allowedBusinesses?: string[] }).allowedBusinesses ?? [];
  if (!isAdmin && !brands.includes(lead.business)) throw new LeadError("You do not have access to this brand", 403);
  return { lead, person: { id: session.user.id, name: name || email || "Team member", email: email || undefined, isAdmin } };
}

const SALES_ROLES = ["SUPER_ADMIN", "ADMIN", "SALES_MANAGER", "BDE"];

/** Everything the lead screen shows, apart from the chats. */
export async function readLeadDetail(lead: ILead) {
  const [notes, people] = await Promise.all([
    Message.find({ leadId: lead._id, channel: "SYSTEM_NOTE" }).sort({ createdAt: -1 }).limit(200).select("content senderInfo createdAt").lean(),
    User.find({ isActive: true, role: { $in: SALES_ROLES } } as object).select("name role allowedBusinesses").sort({ name: 1 }).lean(),
  ]);
  const team = people
    .filter((p) => p.role === "SUPER_ADMIN" || p.role === "ADMIN" || !p.allowedBusinesses || p.allowedBusinesses.includes(lead.business))
    .map((p) => ({ id: String(p._id), name: p.name }));
  return {
    lead: lead.toObject(),
    notes: notes.map((n) => ({ id: String(n._id), text: n.content ?? "", by: n.senderInfo?.name ?? "", at: n.createdAt })),
    team,
  };
}

const text = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional();
export const LeadChanges = z.object({
  fullName: z.string().trim().min(1, "Enter a name").max(120).optional(),
  email: text(200),
  phone: text(40),
  companyName: text(200),
  city: text(120),
  country: text(120),
  estimatedBudget: z.number("Enter the budget as a number").min(0, "The budget cannot be negative").max(1e12).optional(),
  requirementsMessage: text(5000),
  /** Empty means nobody */
  assignedTo: z.string().optional(),
  stageId: z.enum(STAGE_IDS, "Choose a stage from the list").optional(),
  status: z.enum(["ACTIVE", "CONVERTED", "ARCHIVED", "LOST"]).optional(),
});

export const addNote = (leadId: unknown, content: string, person?: LeadPerson) =>
  Message.create({
    leadId: leadId as never,
    channel: "SYSTEM_NOTE",
    direction: "INBOUND",
    ...(person ? { senderId: person.id, senderInfo: { name: person.name, phoneOrEmail: person.email } } : {}),
    content,
    status: "DELIVERED",
  });

/** Saves changes to a lead and records what changed. A new phone or email stops what was waiting for the old one. */
export async function changeLead(lead: ILead, input: z.infer<typeof LeadChanges>, person: LeadPerson): Promise<void> {
  const data = { ...input };
  if (data.phone !== undefined && data.phone !== lead.phone) {
    const phone = normalisePhone(data.phone);
    if (!phone.ok) throw new LeadError(`Check the phone number. ${phone.reason}`, 400);
    data.phone = `+${phone.digits}`;
  }
  if (data.email !== undefined && data.email.toLowerCase() !== (lead.email ?? "")) {
    if (data.email && !normaliseEmail(data.email)) throw new LeadError("Check the email address. It should look like name@example.com", 400);
    data.email = data.email.toLowerCase();
  }

  const labels = {
    fullName: "name",
    phone: "phone",
    email: "email",
    companyName: "company",
    city: "city",
    country: "country",
    estimatedBudget: "budget",
    requirementsMessage: "requirements",
  } as const;
  const before = { WHATSAPP: contactKeyFor("WHATSAPP", lead), EMAIL: contactKeyFor("EMAIL", lead) };
  const changed: string[] = [];
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    if (data[key] === undefined || data[key] === (lead[key] ?? (key === "estimatedBudget" ? 0 : ""))) continue;
    lead.set(key, data[key]);
    changed.push(labels[key]);
  }
  const notes: string[] = [];
  if (changed.length) notes.push(`Changed the ${changed.join(", ").replace(/, ([^,]*)$/, " and $1")}`);

  if (data.stageId && data.stageId !== lead.stageId) {
    notes.push(`Moved from ${stageName(lead.stageId)} to ${stageName(data.stageId)}`);
    lead.stageId = data.stageId;
  }
  if (data.assignedTo !== undefined && data.assignedTo !== String(lead.assignedTo ?? "")) {
    const to = data.assignedTo ? (mongoose.isValidObjectId(data.assignedTo) ? await User.findOne({ _id: data.assignedTo, isActive: true }).select("name").lean() : null) : undefined;
    if (to === null) throw new LeadError("That person is no longer in the team", 400);
    lead.set("assignedTo", to ? to._id : undefined);
    notes.push(to ? `Assigned to ${to.name}` : "Removed the assignment");
  }
  if (data.status) lead.status = data.status;
  if (!lead.isModified()) return;
  // Older leads can hold values the form no longer allows, which must not block an unrelated edit
  await lead.save({ validateModifiedOnly: true });

  const after = { WHATSAPP: contactKeyFor("WHATSAPP", lead), EMAIL: contactKeyFor("EMAIL", lead) };
  for (const channel of ["WHATSAPP", "EMAIL"] as Channel[]) {
    const old = before[channel];
    const now = after[channel];
    if (!old.ok || (now.ok && now.key === old.key)) continue;
    const reason = channel === "WHATSAPP" ? "The phone number was changed" : "The email address was changed";
    await stopFollowUps({ leadId: lead._id, channel }, reason);
    const waiting = await Message.updateMany(
      { leadId: lead._id, channel, direction: "OUTBOUND", status: { $in: ["QUEUED", "PAUSED"] } },
      { $set: { status: "CANCELLED", errorReason: reason } }
    );
    if (waiting.modifiedCount) notes.push(`${waiting.modifiedCount} waiting ${waiting.modifiedCount === 1 ? "message" : "messages"} to the old ${channel === "WHATSAPP" ? "number" : "address"} cancelled`);
  }
  if (changed.includes("name")) await Conversation.updateMany({ leadId: lead._id }, { $set: { name: lead.fullName } });
  if (notes.length) await addNote(lead._id, `${notes.join(". ")}.`, person);
}
