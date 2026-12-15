/**
 * URL-backed screen state for the admin panel. Tabs and filters live in the query string, read with Next's
 * useSearchParams() and written here, so refresh, deep links and the browser's Back button all keep them.
 * Next keeps useSearchParams() in step with window.history, and no server round trip is made.
 *
 * Use "push" for a tab change (Back returns to the previous tab) and "replace" for filters and typing.
 * Empty values are removed, so a default view keeps a clean address. Other parameters and the hash stay.
 */
export function nextUrl(current: string, changes: Record<string, string | number | null | undefined>) {
  const url = new URL(current);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value === "") url.searchParams.delete(key);
    else url.searchParams.set(key, String(value));
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function setUrlParams(changes: Record<string, string | number | null | undefined>, mode: "push" | "replace" = "replace") {
  const next = nextUrl(window.location.href, changes);
  if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
  window.history[mode === "push" ? "pushState" : "replaceState"](null, "", next);
}
