/**
 * Dashboard page controller.
 *
 * Flow: load() fetches meta, orders, products and activities in parallel,
 * keeps them in `state`, then each render*() function draws one widget.
 * Changing the period or chart range only re-renders; it never re-fetches.
 */
import ApexCharts from "apexcharts"
import { api } from "../api.js"
import {
  periodKpis, revenueSeries, categoryBreakdown, topProducts, regionBreakdown,
  monthToDate, ordersInWindow, lowStock, stockState,
} from "../analytics.js"
import { formatCurrency, formatNumber, formatDelta, formatDate, timeAgo } from "../format.js"
import {
  $, escapeHtml, statusBadge, categoryStyle, renderError, renderEmpty, skeletonRows,
  initSourceSwitcher, chartBase, onThemeChange,
} from "../ui.js"

const state = {
  meta: null,
  orders: [],
  products: [],
  activities: [],
  periodDays: 30,
  range: "30d",
}
const charts = {}

// ---------------------------------------------------------------- helpers
function drawChart(key, selector, options) {
  charts[key]?.destroy()
  const el = $(selector)
  el.innerHTML = ""
  charts[key] = new ApexCharts(el, options)
  charts[key].render()
}

const periodOrders = () => ordersInWindow(state.orders, state.meta.referenceDate, state.periodDays)

// ---------------------------------------------------------------- widgets
function renderKpis() {
  const { current, delta } = periodKpis(state.orders, state.meta.referenceDate, state.periodDays)
  const cards = [
    { label: "Revenue", value: formatCurrency(current.revenue), delta: delta.revenue, icon: "currency-rupee", color: "teal" },
    { label: "Orders", value: formatNumber(current.orders), delta: delta.orders, icon: "bag-check", color: "indigo" },
    { label: "Avg. Order Value", value: formatCurrency(current.aov), delta: delta.aov, icon: "receipt", color: "amber" },
    { label: "Customers", value: formatNumber(current.customers), delta: delta.customers, icon: "people", color: "rose" },
  ]
  $("#kpi-row").innerHTML = cards.map((c) => {
    const up = c.delta >= 0
    return `
    <div class="col-6 col-xl-3">
      <div class="card kpi-card">
        <div class="card-body d-flex flex-column flex-sm-row align-items-sm-center gap-3">
          <div class="stats-icon ${c.color}"><i class="bi bi-${c.icon} fs-4 d-flex"></i></div>
          <div class="min-w-0">
            <div class="kpi-label">${c.label}</div>
            <div class="kpi-value text-truncate">${c.value}</div>
            <span class="kpi-delta ${up ? "text-success" : "text-danger"}">
              <i class="bi bi-arrow-${up ? "up" : "down"}-right"></i> ${formatDelta(c.delta)}
              <span class="text-muted fw-normal d-none d-sm-inline">vs prev. ${state.periodDays}d</span>
            </span>
          </div>
        </div>
      </div>
    </div>`
  }).join("")
}

function renderRevenueChart() {
  const s = revenueSeries(state.orders, state.meta.referenceDate, state.range)
  const base = chartBase()
  const narrow = $("#chart-revenue").clientWidth < 520 // phones: fewer ticks, no axis titles
  // Show every n-th x label so they never overlap; the tooltip still shows the full date.
  const step = Math.max(1, Math.ceil(s.labels.length / (narrow ? 4 : 10)))
  const axisLabels = s.labels.map((label, i) => (i % step === 0 ? label : ""))
  drawChart("revenue", "#chart-revenue", {
    ...base,
    chart: { ...base.chart, type: "line", height: 320 },
    series: [
      { name: "Revenue", type: "area", data: s.revenue },
      { name: "Orders", type: "column", data: s.orders },
    ],
    colors: ["#0f766e", "#fbbf24"],
    stroke: { width: [3, 0], curve: "smooth" },
    fill: { type: "solid", opacity: [0.12, 0.6] },
    plotOptions: { bar: { columnWidth: "45%", borderRadius: 3 } },
    xaxis: { categories: axisLabels, labels: { rotate: 0, hideOverlappingLabels: false }, axisTicks: { show: false } },
    yaxis: [
      { min: 0, title: { text: narrow ? undefined : "Revenue" }, labels: { formatter: (v) => formatCurrency(v, { compact: true }) } },
      { min: 0, opposite: true, title: { text: narrow ? undefined : "Orders" }, labels: { formatter: (v) => Math.round(v) } },
    ],
    legend: { position: "top", horizontalAlign: "left" },
    tooltip: { ...base.tooltip, shared: true, x: { formatter: (_, { dataPointIndex }) => s.labels[dataPointIndex] }, y: { formatter: (v, { seriesIndex }) => (seriesIndex === 0 ? formatCurrency(v) : `${v} orders`) } },
  })
}

function renderTarget() {
  const m = monthToDate(state.orders, state.meta.referenceDate, state.meta.monthlyRevenueTarget)
  const monthName = new Date(state.meta.referenceDate).toLocaleDateString("en-IN", { month: "long" })
  $("#target-caption").textContent = `${monthName}: ${m.daysLeft} days left`
  const base = chartBase()
  drawChart("target", "#chart-target", {
    ...base,
    chart: { ...base.chart, type: "radialBar", height: 240 },
    series: [Math.round(m.progress)],
    labels: ["of target"],
    colors: ["#0f766e"],
    plotOptions: {
      radialBar: {
        hollow: { size: "62%" },
        track: { background: base.grid.borderColor },
        dataLabels: {
          name: { offsetY: 22, fontSize: "13px" },
          value: { offsetY: -12, fontSize: "26px", fontWeight: 800, formatter: (v) => `${v}%` },
        },
      },
    },
    stroke: { lineCap: "round" },
  })
  const onTrack = m.projectedPct >= 100
  $("#target-stats").innerHTML = `
    <div class="col-4"><small class="text-muted d-block">MTD</small><strong>${formatCurrency(m.revenue, { compact: true })}</strong></div>
    <div class="col-4"><small class="text-muted d-block">Target</small><strong>${formatCurrency(m.target, { compact: true })}</strong></div>
    <div class="col-4"><small class="text-muted d-block">Projected</small>
      <strong class="${onTrack ? "text-success" : "text-warning"}">${formatCurrency(m.projected, { compact: true })}</strong></div>`
}

function renderCategory() {
  const rows = categoryBreakdown(periodOrders(), state.products)
  if (!rows.length) return renderEmpty($("#chart-category"), "No sales in this period")
  const base = chartBase()
  drawChart("category", "#chart-category", {
    ...base,
    chart: { ...base.chart, type: "donut", height: 300 },
    series: rows.map((r) => Math.round(r.revenue)),
    labels: rows.map((r) => r.category),
    colors: rows.map((r) => categoryStyle(r.category).color),
    legend: { position: "bottom" },
    stroke: { width: 0 },
    plotOptions: {
      pie: {
        donut: {
          size: "68%",
          labels: {
            show: true,
            value: { formatter: (v) => formatCurrency(Number(v), { compact: true }) },
            total: { show: true, label: "Total", formatter: (w) => formatCurrency(w.globals.seriesTotals.reduce((a, b) => a + b, 0), { compact: true }) },
          },
        },
      },
    },
    tooltip: { ...base.tooltip, y: { formatter: (v) => formatCurrency(v) } },
  })
}

function renderTopProducts() {
  const rows = topProducts(periodOrders(), state.products, 5)
  const el = $("#top-products")
  if (!rows.length || !rows[0].revenue) return renderEmpty(el, "No sales in this period")
  const max = rows[0].revenue
  el.innerHTML = rows.map((p) => {
    const { icon, color } = categoryStyle(p.category)
    return `
    <div class="top-product-row">
      <div class="d-flex align-items-center gap-3 mb-1">
        <div class="stats-icon flex-shrink-0" style="width:2.4rem;height:2.4rem;background:${color}"><i class="bi bi-${icon} fs-6 d-flex"></i></div>
        <div class="flex-grow-1 min-w-0">
          <div class="fw-bold text-truncate">${escapeHtml(p.name)}</div>
          <small class="text-muted">${formatNumber(p.units)} sold</small>
        </div>
        <div class="fw-bold tabular">${formatCurrency(p.revenue, { compact: true })}</div>
      </div>
      <div class="progress progress-sm" style="height:5px" role="progressbar" aria-label="${escapeHtml(p.name)} share">
        <div class="progress-bar" style="width:${(p.revenue / max) * 100}%;background:${color}"></div>
      </div>
    </div>`
  }).join("")
}

function renderRegion() {
  const rows = regionBreakdown(periodOrders())
  if (!rows.length) return renderEmpty($("#chart-region"), "No sales in this period")
  const base = chartBase()
  drawChart("region", "#chart-region", {
    ...base,
    chart: { ...base.chart, type: "bar", height: 300 },
    series: [{ name: "Revenue", data: rows.map((r) => Math.round(r.revenue)) }],
    colors: ["#14b8a6"],
    plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: "55%", distributed: false } },
    xaxis: { categories: rows.map((r) => r.region), labels: { formatter: (v) => formatCurrency(Number(v), { compact: true }) } },
    dataLabels: { enabled: true, formatter: (v) => formatCurrency(v, { compact: true }), style: { fontSize: "11px" } },
    tooltip: { ...base.tooltip, y: { formatter: (v) => formatCurrency(v) } },
  })
}

function renderRecentOrders() {
  const rows = state.orders.slice(0, 7)
  $("#recent-orders").innerHTML = rows.map((o) => `
    <tr data-href="orders.html?q=${encodeURIComponent(o.id)}">
      <td class="fw-bold text-nowrap">${escapeHtml(o.id)}</td>
      <td><div class="text-truncate" style="max-width:180px">${escapeHtml(o.customerName)}</div><small class="text-muted">${escapeHtml(o.city)}</small></td>
      <td class="d-none d-md-table-cell text-nowrap">${formatDate(o.date)}</td>
      <td class="text-end tabular text-nowrap">${formatCurrency(o.total)}</td>
      <td>${statusBadge(o.status)}</td>
    </tr>`).join("")
}

function renderStockAlerts() {
  const items = lowStock(state.products).slice(0, 5)
  const el = $("#stock-alerts")
  if (!items.length) return renderEmpty(el, "All products are well stocked", "check2-circle")
  el.innerHTML = `<ul class="list-unstyled mb-0">${items.map((p) => {
    const out = stockState(p) === "out"
    return `<li class="d-flex justify-content-between align-items-center py-2 border-bottom">
      <div class="min-w-0 me-2"><div class="fw-semibold text-truncate">${escapeHtml(p.name)}</div><small class="text-muted">${escapeHtml(p.sku)} &middot; reorder at ${p.reorderLevel}</small></div>
      <span class="badge ${out ? "bg-danger" : "bg-warning text-dark"}">${out ? "Out of stock" : `${p.stock} left`}</span>
    </li>`
  }).join("")}</ul>
  <a href="products.html?stock=low" class="d-inline-block mt-3 small">Review inventory &rarr;</a>`
}

const ACTIVITY_ICONS = {
  order: ["bag-plus", "success"],
  stock: ["exclamation-triangle", "warning"],
  cancel: ["x-circle", "danger"],
  customer: ["person-plus", "info"],
}

function renderActivities() {
  const el = $("#activity-feed")
  if (!state.activities.length) return renderEmpty(el, "No recent activity")
  el.innerHTML = `<ul class="activity-timeline">${state.activities.slice(0, 6).map((a) => {
    const [icon, color] = ACTIVITY_ICONS[a.type] || ["dot", "secondary"]
    return `<li>
      <span class="activity-icon bg-${color}-subtle text-${color}-emphasis"><i class="bi bi-${icon}"></i></span>
      <div class="small fw-semibold">${escapeHtml(a.message)}</div>
      <div class="activity-time">${timeAgo(a.timestamp, state.meta.referenceDate)}${a.amount ? ` &middot; ${formatCurrency(a.amount)}` : ""}</div>
    </li>`
  }).join("")}</ul>`
}

function renderAll() {
  $("#as-of").textContent = formatDate(state.meta.referenceDate)
  renderKpis()
  renderRevenueChart()
  renderTarget()
  renderCategory()
  renderTopProducts()
  renderRegion()
  renderRecentOrders()
  renderStockAlerts()
  renderActivities()
}

// ---------------------------------------------------------------- data
async function load() {
  $("#page-error").innerHTML = ""
  $("#recent-orders").innerHTML = skeletonRows(5, 5)
  try {
    const [meta, orders, products, activities] = await Promise.all([
      api.getMeta(), api.getAllOrders(), api.getProducts(), api.getActivities(),
    ])
    Object.assign(state, {
      meta,
      // newest first regardless of how the source orders them
      orders: [...orders].sort((a, b) => b.date.localeCompare(a.date)),
      products,
      activities,
    })
    renderAll()
  } catch (err) {
    console.error(err)
    renderError($("#page-error"), err, load)
    $("#recent-orders").innerHTML = ""
  }
}

// ---------------------------------------------------------------- events
function bindEvents() {
  $("#period").addEventListener("change", (e) => {
    state.periodDays = Number(e.target.value)
    if (!state.meta) return
    renderKpis()
    renderCategory()
    renderTopProducts()
    renderRegion()
  })
  $("#range-group").addEventListener("change", (e) => {
    state.range = e.target.value
    if (state.meta) renderRevenueChart()
  })
  // Event delegation: one listener for every clickable row.
  $("#recent-orders").addEventListener("click", (e) => {
    const row = e.target.closest("tr[data-href]")
    if (row) window.location.href = row.dataset.href
  })
  // Charts read colours at creation time, so redraw them when the theme flips.
  onThemeChange(() => {
    if (!state.meta) return
    renderRevenueChart()
    renderTarget()
    renderCategory()
    renderRegion()
  })
}

initSourceSwitcher()
bindEvents()
load()
