import type { Metadata } from "next";
import { denyUnlessAllowed } from "@/lib/page-access";
import { PlanForm } from "@/components/messaging/PlanForm";

export const metadata: Metadata = { title: "Edit follow-up plan" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const denied = await denyUnlessAllowed("messages.bulk");
  if (denied) return denied;
  return <PlanForm id={(await params).id} />;
}
