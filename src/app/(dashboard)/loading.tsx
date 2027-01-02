/** Shown while a page is on its way. It has the shape most pages have, and never gets wider than the screen. */
export default function DashboardLoading() {
  return (
    <div className="animate-pulse space-y-4" role="status" aria-label="Loading">
      <div className="flex items-center justify-between gap-3">
        <div className="h-8 w-44 rounded-lg bg-border" />
        <div className="h-11 w-28 rounded-lg bg-border" />
      </div>
      <div className="h-11 w-full rounded-lg border border-border bg-card" />
      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
        {[1, 2, 3, 4, 5].map((i) => <div key={i} className="h-12 w-full rounded-md bg-muted" />)}
      </div>
    </div>
  );
}
