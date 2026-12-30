import type { Metadata } from "next";
import { getSession } from "@/lib/session";
import { AccessDenied } from "@/components/ui/page-header";
import { Senders } from "@/components/messaging/Senders";

export const metadata: Metadata = { title: "Senders" };

export default async function SendersPage() {
  const session = await getSession();
  if (session?.user.role !== "SUPER_ADMIN") return <AccessDenied message="Only the owner can connect numbers and email addresses." />;
  return <Senders />;
}
