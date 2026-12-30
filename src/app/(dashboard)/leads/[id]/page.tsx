import { redirect } from "next/navigation";

/** Old address of the lead page, kept so saved links still work. */
export default async function OldLeadPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/pipeline/${encodeURIComponent((await params).id)}`);
}
