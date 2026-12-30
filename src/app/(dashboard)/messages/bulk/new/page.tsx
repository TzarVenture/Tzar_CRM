import type { Metadata } from "next";
import { denyUnlessAllowed } from "@/lib/page-access";
import { BulkForm } from "@/components/messaging/BulkForm";

export const metadata: Metadata = { title: "New bulk message" };

export default async function Page() {
  const denied = await denyUnlessAllowed("messages.bulk");
  if (denied) return denied;
  return <BulkForm />;
}
