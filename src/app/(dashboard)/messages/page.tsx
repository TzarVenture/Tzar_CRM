import type { Metadata } from "next";
import { InboxFor } from "./InboxFor";

export const metadata: Metadata = { title: "WhatsApp" };

export default function WhatsAppPage() {
  return <InboxFor channel="WHATSAPP" />;
}
