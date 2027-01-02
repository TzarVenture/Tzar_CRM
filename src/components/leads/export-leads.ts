import type { LeadRow } from "./lead-view";

const MAX_ROWS = 10_000;

async function pull(params: URLSearchParams, out: LeadRow[]) {
  for (let page = 1; ; page++) {
    params.set("page", String(page));
    params.set("limit", "200");
    const res = await fetch(`/api/v1/leads?${params}`);
    if (!res.ok) throw new Error("Could not load the leads. Try again");
    const d = await res.json();
    out.push(...d.leads);
    if (page >= d.totalPages || out.length >= MAX_ROWS) return;
  }
}

/** Downloads leads as a file that Excel opens. Give ids, or the filters in use. Returns how many were saved. */
export async function exportLeads(what: { ids: string[] } | { filters: URLSearchParams }): Promise<number> {
  const leads: LeadRow[] = [];
  if ("ids" in what) {
    for (let i = 0; i < what.ids.length; i += 100) await pull(new URLSearchParams({ ids: what.ids.slice(i, i + 100).join(",") }), leads);
  } else await pull(new URLSearchParams(what.filters), leads);
  if (!leads.length) return 0;

  // A cell that starts like a formula would run in Excel, and anyone can type one into a website form
  const cell = (v: unknown) => {
    const s = String(v ?? "");
    const safe = /^[=@\t\r]|^[+-](?![\d\s().-]+$)/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const time = (d?: Date) => (d ? new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Kolkata" }) : "");
  const columns: [string, (l: LeadRow) => unknown][] = [
    ["Lead ID", (l) => l.leadCustomId],
    ["Brand", (l) => l.business?.toUpperCase()],
    ["Full Name", (l) => l.fullName],
    ["Email Address", (l) => l.email],
    ["Phone Number", (l) => l.phone],
    ["Company Name", (l) => l.companyName],
    ["City", (l) => l.city],
    ["Source", (l) => l.source],
    ["Stage Status", (l) => l.stageId],
    ["Score", (l) => l.score || 0],
    ["Estimated Budget (INR)", (l) => l.estimatedBudget || 0],
    ["SLA Deadline", (l) => time(l.slaDeadline)],
    ["Occasion / Event Type", (l) => l.titepoData?.eventType],
    ["Kids Quantity", (l) => l.titepoData?.kidsCount],
    ["Budget Per Gift", (l) => l.titepoData?.budgetPerGift],
    ["Age Group", (l) => l.titepoData?.childAgeGroup],
    ["Event Date", (l) => l.titepoData?.eventDate],
    ["Special Requirements", (l) => l.titepoData?.specialRequirements],
    ["Created Date", (l) => time(l.createdAt)],
  ];
  const csv = "\uFEFF" + [columns.map(([h]) => cell(h)).join(","), ...leads.map((l) => columns.map(([, get]) => cell(get(l))).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `Tzar_CRM_Leads_${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  return leads.length;
}
