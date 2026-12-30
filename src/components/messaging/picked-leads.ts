/** Hands the leads ticked in the pipeline to the bulk message form. Kept in the tab, not in the address bar. */
const KEY = "tzar-bulk-picked";

export function savePicked(ids: string[]) {
  sessionStorage.setItem(KEY, JSON.stringify(ids));
}

export function readPicked(): string[] | undefined {
  try {
    const ids = JSON.parse(sessionStorage.getItem(KEY) ?? "");
    return Array.isArray(ids) && ids.length ? ids : undefined;
  } catch {
    return undefined;
  }
}
