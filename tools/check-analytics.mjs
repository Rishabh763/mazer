/**
 * Quick sanity checks for the pure analytics/query functions.
 * They have no DOM dependencies, so Node can import them directly.
 * Usage: npm run check
 */
import assert from "assert/strict"
import { readFileSync } from "fs"
import {
  periodKpis, revenueSeries, monthToDate, isRevenue, statusCounts, stockState, categoryBreakdown,
} from "../src/assets/js/nimbus/analytics.js"
import { applyQuery } from "../src/assets/js/nimbus/query.js"

const data = JSON.parse(readFileSync(new URL("../src/static/data/data.json", import.meta.url)))
const { orders, products, meta } = data
const ref = meta.referenceDate
let passed = 0
const check = (name, fn) => { fn(); passed++; console.log(`  ok  ${name}`) }

check("12m series sums to revenue of the last 12 calendar months", () => {
  const s = revenueSeries(orders, ref, "12m")
  assert.equal(s.labels.length, 12)
  const months = new Set(s.labels.map((_, i) => {
    const d = new Date(new Date(ref).getFullYear(), new Date(ref).getMonth() - 11 + i, 1)
    return `${d.getFullYear()}-${d.getMonth()}`
  }))
  const expected = orders.filter((o) => isRevenue(o) && months.has(`${new Date(o.date).getFullYear()}-${new Date(o.date).getMonth()}`))
    .reduce((t, o) => t + o.total, 0)
  assert.ok(Math.abs(s.revenue.reduce((a, b) => a + b, 0) - expected) <= 12) // per-bucket rounding
})

check("30d series has 30 daily buckets and matches 30d KPI revenue", () => {
  const s = revenueSeries(orders, ref, "30d")
  assert.equal(s.labels.length, 30)
  const k = periodKpis(orders, ref, 30)
  assert.ok(Math.abs(s.revenue.reduce((a, b) => a + b, 0) - k.current.revenue) <= 30)
  assert.equal(s.orders.reduce((a, b) => a + b, 0), k.current.orders)
})

check("cancelled and returned orders never count as revenue", () => {
  assert.equal(isRevenue({ status: "Cancelled" }), false)
  assert.equal(isRevenue({ status: "Returned" }), false)
  assert.equal(isRevenue({ status: "Shipped" }), true)
})

check("status counts add up to all orders", () => {
  const counts = statusCounts(orders)
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), orders.length)
})

check("month-to-date progress is consistent", () => {
  const m = monthToDate(orders, ref, meta.monthlyRevenueTarget)
  assert.ok(m.revenue > 0 && m.progress > 0 && m.progress <= 100)
  assert.ok(m.projected >= m.revenue)
})

check("category revenue covers every product category", () => {
  const cats = new Set(products.map((p) => p.category))
  assert.equal(categoryBreakdown(orders, products).length, cats.size)
})

check("stock state thresholds", () => {
  assert.equal(stockState({ stock: 0, reorderLevel: 10 }), "out")
  assert.equal(stockState({ stock: 10, reorderLevel: 10 }), "low")
  assert.equal(stockState({ stock: 11, reorderLevel: 10 }), "in")
})

check("applyQuery filters, searches, sorts and paginates", () => {
  const rows = [
    { id: 1, name: "Alpha", status: "a", total: 30 },
    { id: 2, name: "Beta", status: "b", total: 10 },
    { id: 3, name: "Alpine", status: "a", total: 20 },
  ]
  const r = applyQuery(rows, { q: "alp", searchFields: ["name"], filters: { status: "a" }, sort: "total", order: "asc", page: 1, limit: 1 })
  assert.equal(r.total, 2)
  assert.deepEqual(r.items.map((x) => x.id), [3])
})

console.log(`\n${passed} checks passed`)
