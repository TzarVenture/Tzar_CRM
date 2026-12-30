import { NextResponse } from "next/server";
import Lead from "@/models/Lead";
import { changeLead, LeadChanges, LeadError, openLead, readLeadDetail } from "@/lib/lead-detail";
import { answer } from "@/lib/lead-route";
import { forgetLeads } from "@/lib/messaging/store";

type Ctx = { params: Promise<{ id: string }> };

export const GET = (_req: Request, { params }: Ctx) =>
  answer(async () => {
    const { lead } = await openLead((await params).id);
    return NextResponse.json(await readLeadDetail(lead));
  });

export const PATCH = (req: Request, { params }: Ctx) =>
  answer(async () => {
    const input = LeadChanges.parse(await req.json());
    const { lead, person } = await openLead((await params).id);
    await changeLead(lead, input, person);
    return NextResponse.json(await readLeadDetail(lead));
  });

export const DELETE = (_req: Request, { params }: Ctx) =>
  answer(async () => {
    const { lead, person } = await openLead((await params).id);
    if (!person.isAdmin) throw new LeadError("Only an admin can delete leads", 403);
    await Lead.deleteOne({ _id: lead._id });
    await forgetLeads([String(lead._id)]);
    return NextResponse.json({ ok: true });
  });
