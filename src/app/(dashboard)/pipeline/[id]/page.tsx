import type { Metadata } from "next";
import { denyUnlessAllowed } from "@/lib/page-access";
import { LeadPage } from "@/components/leads/LeadPage";

export const metadata: Metadata = { title: "Lead" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const denied = await denyUnlessAllowed("leads.pipeline");
  if (denied) return denied;
  const { id } = await params;
  return <LeadPage key={id} leadId={id} />;
}
