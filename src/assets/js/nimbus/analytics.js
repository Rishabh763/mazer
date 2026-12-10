/**
 * Pure functions that turn raw orders/products into dashboard metrics.
 * No DOM access here, so the logic is easy to reason about and test
 * (see tools/check-analytics.mjs).
 *
 * Conventions
 * - "Revenue" counts only orders that were not Cancelled or Returned.
 * - Periods are measured backwards from the dataset's reference date, not
 *   from the browser clock, so the sample data always looks "current".
 */
export const NON_REVENUE_STATUSES = new Set(["Cancelled", "Returned"])
const DAY = 24 * 60 * 60 * 1000

export const isRevenue = (order) => !NON_REVENUE_STATUSES.has(order.status)

/** Local-time YYYY-MM-DD key. */
const dayKey = (d) => {
  const x = new Date(d)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`
}
const monthKey = (d) => dayKey(d).slice(0, 7)

/** Orders with date in (end - days, end]. */
export function ordersInWindow(orders, end, days) {
  const endMs = new Date(end).getTime()
  const startMs = endMs - days * DAY
  return orders.filter((o) => {
    const t = new Date(o.date).getTime()
    return t > startMs && t <= endMs
  })
}

const pctChange = (current, previous) => (previous ? ((current - previous) / previous) * 100 : NaN)

function summarise(orders) {
  const paid = orders.filter(isRevenue)
  const revenue = paid.reduce((s, o) => s + o.total, 0)
  return {
    revenue,
    orders: orders.length,
    aov: paid.length ? revenue / paid.length : 0,
    customers: new Set(orders.map((o) => o.customerId)).size,
  }
}

/**
 * KPIs for the last `days` days, each with % change vs the preceding
 * window of the same length.
 */
export function periodKpis(orders, reference, days) {
  const current = summarise(ordersInWindow(orders, reference, days))
  const prevEnd = new Date(new Date(reference).getTime() - days * DAY)
  const previous = summarise(ordersInWindow(orders, prevEnd, days))
  const delta = {}
  for (const key of Object.keys(current)) delta[key] = pctChange(current[key], previous[key])
  return { current, previous, delta }
}

/**
 * Time series for the revenue chart.
 * range: "7d" | "30d" -> daily buckets, "12m" -> monthly buckets.
 * Empty buckets are filled with zeros so the x-axis is continuous.
 */
export function revenueSeries(orders, reference, range) {
  const ref = new Date(reference)
  const buckets = new Map()

  if (range === "12m") {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1)
      buckets.set(monthKey(d), { label: d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }), revenue: 0, orders: 0 })
    }
    for (const o of orders) {
      const b = buckets.get(monthKey(o.date))
      if (!b) continue
      b.orders++
      if (isRevenue(o)) b.revenue += o.total
    }
  } else {
    const days = range === "7d" ? 7 : 30
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(ref.getTime() - i * DAY)
      buckets.set(dayKey(d), { label: d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }), revenue: 0, orders: 0 })
    }
    for (const o of ordersInWindow(orders, ref, days)) {
      const b = buckets.get(dayKey(o.date))
      if (!b) continue
      b.orders++
      if (isRevenue(o)) b.revenue += o.total
    }
  }

  const rows = [...buckets.values()]
  return {
    labels: rows.map((r) => r.label),
    revenue: rows.map((r) => Math.round(r.revenue)),
    orders: rows.map((r) => r.orders),
  }
}

/** Revenue per category from order line items (before order-level discounts). */
export function categoryBreakdown(orders, products) {
  const categoryOf = new Map(products.map((p) => [p.id, p.category]))
  const totals = {}
  for (const o of orders.filter(isRevenue)) {
    for (const item of o.items) {
      const cat = categoryOf.get(item.productId) || "Other"
      totals[cat] = (totals[cat] || 0) + item.qty * item.price
    }
  }
  return Object.entries(totals)
    .map(([category, revenue]) => ({ category, revenue }))
    .sort((a, b) => b.revenue - a.revenue)
}

/** Units sold and revenue per product id. */
export function productSales(orders) {
  const map = new Map()
  for (const o of orders.filter(isRevenue)) {
    for (const item of o.items) {
      const row = map.get(item.productId) || { units: 0, revenue: 0 }
      row.units += item.qty
      row.revenue += item.qty * item.price
      map.set(item.productId, row)
    }
  }
  return map
}

export function topProducts(orders, products, limit = 5) {
  const sales = productSales(orders)
  return products
    .map((p) => ({ ...p, ...(sales.get(p.id) || { units: 0, revenue: 0 }) }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit)
}

export function regionBreakdown(orders) {
  const totals = {}
  for (const o of orders.filter(isRevenue)) totals[o.region] = (totals[o.region] || 0) + o.total
  return Object.entries(totals)
    .map(([region, revenue]) => ({ region, revenue }))
    .sort((a, b) => b.revenue - a.revenue)
}

export function statusCounts(orders) {
  return orders.reduce((acc, o) => {
    acc[o.status] = (acc[o.status] || 0) + 1
    return acc
  }, {})
}

/**
 * Month-to-date revenue vs target, plus a straight-line projection
 * for the full month (MTD / days elapsed * days in month).
 */
export function monthToDate(orders, reference, target) {
  const ref = new Date(reference)
  const key = monthKey(ref)
  const revenue = orders
    .filter((o) => isRevenue(o) && monthKey(o.date) === key)
    .reduce((s, o) => s + o.total, 0)
  const daysInMonth = new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate()
  const elapsed = ref.getDate()
  const projected = (revenue / elapsed) * daysInMonth
  return {
    revenue,
    target,
    projected,
    progress: target ? Math.min(100, (revenue / target) * 100) : 0,
    projectedPct: target ? (projected / target) * 100 : 0,
    daysLeft: daysInMonth - elapsed,
  }
}

export const stockState = (p) =>
  p.stock === 0 ? "out" : p.stock <= p.reorderLevel ? "low" : "in"

export const lowStock = (products) =>
  products.filter((p) => stockState(p) !== "in").sort((a, b) => a.stock - b.stock)
