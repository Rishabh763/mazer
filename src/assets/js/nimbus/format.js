/** Locale-aware formatting helpers (Indian numbering, INR). */
const LOCALE = "en-IN"

const inr = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "INR", maximumFractionDigits: 0 })
const inrCompact = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 })
const num = new Intl.NumberFormat(LOCALE)
const dateFmt = new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "short", year: "numeric" })
const dateTimeFmt = new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })

export const formatCurrency = (value, { compact = false } = {}) =>
  (compact ? inrCompact : inr).format(value || 0)

export const formatNumber = (value) => num.format(value || 0)

export const formatDate = (iso) => dateFmt.format(new Date(iso))

export const formatDateTime = (iso) => dateTimeFmt.format(new Date(iso))

/** Signed percentage, e.g. +12.4% / -3.0%. Returns "n/a" when undefined. */
export const formatDelta = (pct) =>
  Number.isFinite(pct) ? `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%` : "n/a"

/**
 * "3h ago" style relative time measured from `reference` (the dataset's
 * reference date), so sample data reads naturally whatever today is.
 */
export function timeAgo(iso, reference = new Date()) {
  const seconds = Math.max(0, (new Date(reference) - new Date(iso)) / 1000)
  const units = [["d", 86400], ["h", 3600], ["m", 60]]
  for (const [label, size] of units) {
    if (seconds >= size) return `${Math.floor(seconds / size)}${label} ago`
  }
  return "just now"
}
