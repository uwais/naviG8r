/**
 * Market switcher targets. Nginx geo-sends first-time India visitors on `/` to `/in/`
 * only when there is no cookie and no `?market=`. A client bounce to `/` without that
 * query, while localStorage still says US, loops: nginx 302 → /in/ → `/` → 302.
 */

export function indiaToUsHref(forced, pref) {
  const f = String(forced || "").toLowerCase();
  const p = String(pref || "").toLowerCase();
  if (f === "us" || (!f && p === "us")) return "/?market=us";
  return "";
}

export function usToIndiaHref(forced, pref, isApex) {
  const f = String(forced || "").toLowerCase();
  const p = String(pref || "").toLowerCase();
  if (f === "in") return "/in/?market=in";
  if (isApex && !f && p === "in") return "/in/?market=in";
  return "";
}
