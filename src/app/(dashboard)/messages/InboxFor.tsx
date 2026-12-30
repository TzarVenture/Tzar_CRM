import { Suspense } from "react";
import { denyUnlessAllowed } from "@/lib/page-access";
import { getSession } from "@/lib/session";
import { Inbox } from "@/components/messaging/Inbox";

const ALL = ["tzar", "adshalaa", "crownleaf", "titepo"];

export async function InboxFor({ channel }: { channel: "WHATSAPP" | "EMAIL" }) {
  const denied = await denyUnlessAllowed("messages.inbox");
  if (denied) return denied;
  const session = await getSession();
  const role = session?.user.role;
  const given = (session?.user as { allowedBusinesses?: string[] } | undefined)?.allowedBusinesses ?? ALL;
  return (
    <Suspense>
      <Inbox key={channel} channel={channel} brands={role === "SUPER_ADMIN" || role === "ADMIN" ? ALL : given} />
    </Suspense>
  );
}
