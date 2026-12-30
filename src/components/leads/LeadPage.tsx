"use client";

import { useRouter } from "next/navigation";
import { LeadDetails } from "./LeadDetails";

/** A lead on its own page, for links from the inbox, search and notifications. */
export function LeadPage({ leadId }: { leadId: string }) {
  const router = useRouter();
  const back = () => router.push("/pipeline");
  return (
    <div className="h-[calc(100dvh-var(--header-height)-7.5rem)] min-h-[520px] overflow-hidden rounded-xl border border-border shadow-xs md:h-[calc(100dvh-var(--header-height)-4rem)]">
      <LeadDetails leadId={leadId} onBack={back} onDeleted={back} />
    </div>
  );
}
