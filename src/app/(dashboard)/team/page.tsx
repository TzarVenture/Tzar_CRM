import type { Metadata } from "next";
import { getSession } from "@/lib/session";
import TeamDirectory from "@/components/team/TeamDirectory";
import { AccessDenied } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage() {
  const session = await getSession();

  if (session?.user?.role !== "SUPER_ADMIN") {
    return <AccessDenied message="Only the owner can manage team members." />;
  }

  return (
    <div className="animate-fade-in">
      <TeamDirectory />
    </div>
  );
}
