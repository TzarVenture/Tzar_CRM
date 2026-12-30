import type { Metadata } from "next";
import { Suspense } from "react";
import { getSession } from "@/lib/session";
import { denyUnlessAllowed } from "@/lib/page-access";
import { Inbox } from "@/components/messaging/Inbox";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage() {
  const denied = await denyUnlessAllowed("messages.inbox");
  if (denied) return denied;
  const session = await getSession();
  const role = session?.user.role;
  const all = ["tzar", "adshalaa", "crownleaf", "titepo"];
  const given = (session?.user as { allowedBusinesses?: string[] } | undefined)?.allowedBusinesses ?? all;
  return (
    <Suspense>
      <Inbox brands={role === "SUPER_ADMIN" || role === "ADMIN" ? all : given} />
    </Suspense>
  );
}
