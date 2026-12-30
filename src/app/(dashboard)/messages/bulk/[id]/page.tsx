import type { Metadata } from "next";
import { denyUnlessAllowed } from "@/lib/page-access";
import { BulkDetail } from "@/components/messaging/BulkDetail";

export const metadata: Metadata = { title: "Bulk message" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const denied = await denyUnlessAllowed("messages.bulk");
  if (denied) return denied;
  return <BulkDetail id={(await params).id} />;
}
