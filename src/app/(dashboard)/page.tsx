import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { homePath } from "@/lib/permissions";

/** Landing route: sends each person to the first page they are allowed to open. */
export default async function HomePage() {
  const session = await getSession();
  redirect(homePath(session?.user?.permissions ?? []));
}
