import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { AccessDenied } from "@/components/ui/page-header";
import { Senders } from "@/components/messaging/Senders";

export const metadata: Metadata = { title: "Senders" };

export default async function SendersPage() {
  const session = await auth();
  if (session?.user.role !== "SUPER_ADMIN") return <AccessDenied message="Only the owner can connect numbers and email addresses." />;
  return <Senders />;
}
