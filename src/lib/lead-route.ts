import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { LeadError } from "./lead-detail";

/** Turns a refusal into a message the person can act on. */
export async function answer(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof LeadError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof ZodError) return NextResponse.json({ error: err.issues[0]?.message || "Some details are missing" }, { status: 400 });
    if (err instanceof SyntaxError) return NextResponse.json({ error: "The request could not be read" }, { status: 400 });
    console.error("Lead route error:", err);
    return NextResponse.json({ error: "Something went wrong on our side. Try again" }, { status: 500 });
  }
}
