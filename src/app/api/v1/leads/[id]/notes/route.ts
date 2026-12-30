import { NextResponse } from "next/server";
import { z } from "zod";
import { addNote, openLead } from "@/lib/lead-detail";
import { answer } from "@/lib/lead-route";

const Note = z.object({ content: z.string().trim().min(1, "Write a note first").max(5000, "Keep the note under 5,000 characters") });

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  answer(async () => {
    const { content } = Note.parse(await req.json());
    const { lead, person } = await openLead((await params).id);
    const note = await addNote(lead._id, content, person);
    return NextResponse.json({ note: { id: String(note._id), text: content, by: person.name, at: note.createdAt } }, { status: 201 });
  });
