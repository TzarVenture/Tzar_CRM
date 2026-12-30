import "server-only";
import { cache } from "react";
import { auth } from "@/lib/auth";

/** The signed-in person. The layout and the page both ask, and this makes it one database check per page view. */
export const getSession = cache(async () => auth());
