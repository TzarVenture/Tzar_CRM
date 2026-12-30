import type { Metadata } from "next";
import { InboxFor } from "../InboxFor";

export const metadata: Metadata = { title: "Email" };

export default function EmailPage() {
  return <InboxFor channel="EMAIL" />;
}
