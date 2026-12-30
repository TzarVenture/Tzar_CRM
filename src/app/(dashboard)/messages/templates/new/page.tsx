import type { Metadata } from "next";
import { denyUnlessAllowed } from "@/lib/page-access";
import { TemplateForm } from "@/components/messaging/TemplateForm";

export const metadata: Metadata = { title: "New template" };

export default async function Page() {
  const denied = await denyUnlessAllowed("messages.bulk");
  if (denied) return denied;
  return <TemplateForm />;
}
