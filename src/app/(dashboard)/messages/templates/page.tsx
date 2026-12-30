import type { Metadata } from "next";
import { denyUnlessAllowed } from "@/lib/page-access";
import { Templates } from "@/components/messaging/Templates";

export const metadata: Metadata = { title: "WhatsApp templates" };

export default async function Page() {
  const denied = await denyUnlessAllowed("messages.bulk");
  if (denied) return denied;
  return <Templates />;
}
