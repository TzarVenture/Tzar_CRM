import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { auth } from "@/lib/auth";
import dbConnect from "@/lib/db";
import { can, type PermissionKey } from "@/lib/permissions";
import { ComposeError } from "./compose";
import { GraphError, NoAnswerError } from "./graph";
import { messagingDb } from "./store";

const ALL_BRANDS = ["tzar", "adshalaa", "crownleaf", "titepo"];

export interface Person {
  id: string;
  name: string;
  isOwner: boolean;
  /** Owner or admin */
  isAdmin: boolean;
  /** Brands this person may work with */
  brands: string[];
}

export const problem = (error: string, status = 400) => NextResponse.json({ error }, { status });

type Need = PermissionKey | "owner";
type Params = Record<string, string>;

/**
 * Wraps every messaging route: checks the login and permission, works out the brands, connects to the database,
 * and turns errors into a message the person can act on.
 */
export function messagingRoute<P extends Params = Params>(
  need: Need,
  handler: (req: Request, person: Person, params: P) => Promise<Response>,
  /** Set to false for changes that never add a message. The index check is slow on a server that has just started */
  { checkIndexes = true } = {}
) {
  return async (req: Request, ctx: { params: Promise<P> }): Promise<Response> => {
    const session = await auth();
    if (!session) return problem("Please sign in again", 401);
    const { role, permissions, id, name, email } = session.user;
    const allowed = need === "owner" ? role === "SUPER_ADMIN" : can({ role, permissions }, need);
    if (!allowed) return problem("You do not have access to this", 403);
    const given = (session.user as { allowedBusinesses?: string[] }).allowedBusinesses ?? [];
    const person: Person = {
      id,
      name: name || email || "Team member",
      isOwner: role === "SUPER_ADMIN",
      isAdmin: role === "SUPER_ADMIN" || role === "ADMIN",
      brands: role === "SUPER_ADMIN" || role === "ADMIN" ? ALL_BRANDS : given,
    };
    try {
      // Reading does not depend on the unique indexes, so only changes wait for them
      await (req.method === "GET" || !checkIndexes ? dbConnect() : messagingDb());
      return await handler(req, person, await ctx.params);
    } catch (err) {
      if (err instanceof ComposeError) return problem(err.message);
      if (err instanceof ZodError) return problem(err.issues[0]?.message || "Some details are missing");
      if (err instanceof SyntaxError) return problem("The request could not be read");
      if (err instanceof GraphError) return problem(err.detail || err.message, 502);
      if (err instanceof NoAnswerError) return problem("The messaging service did not answer. Try again in a minute", 504);
      console.error("Messaging route error:", err);
      return problem("Something went wrong on our side. Try again", 500);
    }
  };
}

export function requireBrand(person: Person, business: string | undefined | null) {
  if (!business || !person.brands.includes(business)) throw new ComposeError("You do not have access to this brand");
}
