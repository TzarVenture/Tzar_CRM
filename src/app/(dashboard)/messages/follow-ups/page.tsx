import type { Metadata } from "next";
import { denyUnlessAllowed } from "@/lib/page-access";
import { FollowUps } from "@/components/messaging/FollowUps";

export const metadata: Metadata = { title: "Follow-ups" };

export default async function Page() {
  const denied = await denyUnlessAllowed("messages.inbox");
  if (denied) return denied;
  return <FollowUps />;
}
