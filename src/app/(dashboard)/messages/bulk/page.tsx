import type { Metadata } from "next";
import { denyUnlessAllowed } from "@/lib/page-access";
import { BulkList } from "@/components/messaging/BulkList";

export const metadata: Metadata = { title: "Bulk messages" };

export default async function Page() {
  const denied = await denyUnlessAllowed("messages.bulk");
  if (denied) return denied;
  return <BulkList />;
}
