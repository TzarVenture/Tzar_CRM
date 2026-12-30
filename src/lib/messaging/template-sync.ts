import "server-only";
import WhatsAppTemplate from "@/models/WhatsAppTemplate";
import { listTemplates } from "./graph";

/** Refreshes the CRM's copy of the templates from Meta, and drops the ones Meta no longer has. */
export async function syncTemplates(wabaId: string): Promise<number> {
  const templates = await listTemplates(wabaId);
  const syncedAt = new Date();
  if (templates.length) {
    await WhatsAppTemplate.bulkWrite(
      templates.map((t) => ({
        updateOne: {
          filter: { wabaId, name: t.name, language: t.language },
          update: {
            $set: {
              metaId: t.id,
              category: t.category,
              status: t.status,
              components: t.components,
              rejectedReason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : "",
              syncedAt,
            },
          },
          upsert: true,
        },
      }))
    );
  }
  await WhatsAppTemplate.deleteMany({ wabaId, syncedAt: { $lt: syncedAt } });
  return templates.length;
}
