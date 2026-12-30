import type { Metadata } from "next";
import { denyUnlessAllowed } from "@/lib/page-access";
import { PlanForm } from "@/components/messaging/PlanForm";

export const metadata: Metadata = { title: "New follow-up plan" };

export default async function Page() {
  const denied = await denyUnlessAllowed("messages.bulk");
  if (denied) return denied;
  return <PlanForm />;
}
