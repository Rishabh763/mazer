/**
 * Orders page controller.
 *
 * All filtering, searching, sorting and pagination go through api.getOrders(),
 * so in "api" mode they happen on the server (json-server query params) and in
 * "json" mode in memory. The UI state is mirrored to the URL so a filtered view
 * can be bookmarked or shared (e.g. orders.html?status=Pending&q=Mumbai).
 */
import { api } from "../api.js"
import { statusCounts } from "../analytics.js"
import { formatCurrency, formatDate, formatDateTime, formatNumber } from "../format.js"
import {
  $, escapeHtml, statusBadge, renderError, renderEmpty, skeletonRows, toast, debounce,
  initSourceSwitcher, ORDER_STATUSES, STATUS_STYLES,
} from "../ui.js"

const COLS = 7
const DEFAULTS = { q: "", status: "", payment: "", channel: "", sort: "date", order: "desc", page: 1, limit: 15 }

const url = new URLSearchParams(window.location.search)
const state = {
  ...DEFAULTS,
  q: url.get("q") || "",
  status: url.get("status") || "",
  page: Number(url.get("page")) || 1,
}
let requestId = 0 // guards against out-of-order responses while typing
let currentOrder = null

const modal = () => window.bootstrap.Modal.getOrCreateInstance($("#order-modal"))

function buildQuery({ paginate = true } = {}) {
  return {
    q: state.q,
    filters: { status: state.status, paymentMethod: state.payment, channel: state.channel },
    sort: state.sort,
    order: state.order,
    ...(paginate ? { page: state.page, limit: state.limit } : {}),
  }
}

function syncUrl() {
  const params = new URLSearchParams()
  if (state.q) params.set("q", state.q)
  if (state.status) params.set("status", state.status)
  if (state.page > 1) params.set("page", state.page)
  const qs = params.toString()
  history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname)
}

// ---------------------------------------------------------------- render
function renderRows(items) {
  const body = $("#orders-body")
  if (!items.length) {
    body.innerHTML = `<tr><td colspan="${COLS}"></td></tr>`
    return renderEmpty(body.querySelector("td"), "No orders match these filters", "search")
  }
  body.innerHTML = items.map((o) => `
    <tr data-id="${escapeHtml(o.id)}" tabindex="0" aria-label="Open ${escapeHtml(o.id)}">
      <td class="fw-bold text-nowrap">${escapeHtml(o.id)}<small class="d-block d-sm-none text-muted fw-normal">${formatDate(o.date)}</small></td>
      <td class="text-nowrap d-none d-sm-table-cell">${formatDate(o.date)}</td>
      <td><div class="text-truncate" style="max-width:min(200px,38vw)">${escapeHtml(o.customerName)}</div>
          <small class="text-muted">${o.items.length} item${o.items.length > 1 ? "s" : ""} &middot; ${escapeHtml(o.channel)}</small></td>
      <td class="d-none d-lg-table-cell">${escapeHtml(o.city)}</td>
      <td class="d-none d-md-table-cell">${escapeHtml(o.paymentMethod)}</td>
      <td class="text-end tabular text-nowrap">${formatCurrency(o.total)}</td>
      <td>${statusBadge(o.status)}</td>
    </tr>`).join("")
}

/** Page numbers with ellipses: 1 … 4 5 [6] 7 8 … 20 */
function pageWindow(current, last) {
  const pages = new Set([1, last, current - 1, current, current + 1])
  if (current <= 3) [2, 3, 4].forEach((p) => pages.add(p))
  if (current >= last - 2) [last - 1, last - 2, last - 3].forEach((p) => pages.add(p))
  const sorted = [...pages].filter((p) => p >= 1 && p <= last).sort((a, b) => a - b)
  const out = []
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1] > 1) out.push("…")
    out.push(p)
  })
  return out
}

function renderPagination(total) {
  const last = Math.max(1, Math.ceil(total / state.limit))
  const item = (label, page, { disabled = false, active = false, aria = "" } = {}) =>
    `<li class="page-item ${disabled ? "disabled" : ""} ${active ? "active" : ""}">
      <a class="page-link" href="#" data-page="${page}" ${aria ? `aria-label="${aria}"` : ""} ${active ? 'aria-current="page"' : ""}>${label}</a></li>`
  $("#pagination").innerHTML = [
    item('<i class="bi bi-chevron-left"></i>', state.page - 1, { disabled: state.page === 1, aria: "Previous" }),
    ...pageWindow(state.page, last).map((p) =>
      p === "…" ? '<li class="page-item disabled"><span class="page-link">…</span></li>' : item(p, p, { active: p === state.page })),
    item('<i class="bi bi-chevron-right"></i>', state.page + 1, { disabled: state.page === last, aria: "Next" }),
  ].join("")

  const from = total ? (state.page - 1) * state.limit + 1 : 0
  const to = Math.min(total, state.page * state.limit)
  $("#result-info").textContent = `Showing ${formatNumber(from)}-${formatNumber(to)} of ${formatNumber(total)}`
}

function renderSortHeaders() {
  document.querySelectorAll("th[data-sort]").forEach((th) => {
    const active = th.dataset.sort === state.sort
    th.classList.toggle("sort-asc", active && state.order === "asc")
    th.classList.toggle("sort-desc", active && state.order === "desc")
    th.setAttribute("aria-sort", active ? (state.order === "asc" ? "ascending" : "descending") : "none")
  })
}

function renderStatusTabs(counts) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const tabs = [["", "All", total], ...ORDER_STATUSES.map((s) => [s, s, counts[s] || 0])]
  $("#status-tabs").innerHTML = tabs.map(([value, label, count]) => {
    const active = value === state.status
    const color = value ? STATUS_STYLES[value].color : "primary"
    return `<li class="nav-item" role="presentation">
      <button class="nav-link text-nowrap ${active ? "active" : ""}" type="button" data-status="${value}" role="tab" aria-selected="${active}">
        ${label} <span class="badge ${active ? "bg-white text-primary" : `bg-${color}-subtle text-${color}-emphasis`} ms-1">${formatNumber(count)}</span>
      </button></li>`
  }).join("")
}

// ---------------------------------------------------------------- data
async function loadOrders() {
  const id = ++requestId
  syncUrl()
  renderSortHeaders()
  $("#orders-error").innerHTML = ""
  $("#orders-body").innerHTML = skeletonRows(Math.min(state.limit, 10), COLS)
  try {
    const { items, total } = await api.getOrders(buildQuery())
    if (id !== requestId) return // a newer request has started, drop this one
    // Clamp the page if filters shrank the result set (e.g. ?page=99).
    const last = Math.max(1, Math.ceil(total / state.limit))
    if (state.page > last) {
      state.page = last
      return loadOrders()
    }
    renderRows(items)
    renderPagination(total)
  } catch (err) {
    if (id !== requestId) return
    console.error(err)
    $("#orders-body").innerHTML = ""
    renderError($("#orders-error"), err, loadOrders)
  }
}

async function loadCounts() {
  try {
    renderStatusTabs(statusCounts(await api.getAllOrders()))
  } catch {
    $("#status-tabs").innerHTML = ""
  }
}

// ---------------------------------------------------------------- modal
function renderOrderDetail(o) {
  $("#order-modal-title").innerHTML = `${escapeHtml(o.id)} <span class="ms-2">${statusBadge(o.status)}</span>`
  $("#order-modal-body").innerHTML = `
    <div class="row g-3 mb-3">
      <div class="col-sm-6">
        <h6 class="text-muted small text-uppercase mb-1">Customer</h6>
        <div class="fw-bold">${escapeHtml(o.customerName)}</div>
        <div class="text-muted">${escapeHtml(o.city)} &middot; ${escapeHtml(o.region)}</div>
      </div>
      <div class="col-sm-6">
        <h6 class="text-muted small text-uppercase mb-1">Placed</h6>
        <div class="fw-bold">${formatDateTime(o.date)}</div>
        <div class="text-muted">${escapeHtml(o.paymentMethod)} &middot; ${escapeHtml(o.channel)}</div>
      </div>
    </div>
    <div class="table-responsive">
      <table class="table table-sm mb-0">
        <thead><tr><th>Item</th><th class="text-center">Qty</th><th class="text-end">Price</th><th class="text-end">Amount</th></tr></thead>
        <tbody>${o.items.map((it) => `
          <tr><td>${escapeHtml(it.name)}</td><td class="text-center">${it.qty}</td>
          <td class="text-end tabular">${formatCurrency(it.price)}</td><td class="text-end tabular">${formatCurrency(it.qty * it.price)}</td></tr>`).join("")}
        </tbody>
        <tfoot class="tabular">
          <tr><td colspan="3" class="text-end text-muted">Subtotal</td><td class="text-end">${formatCurrency(o.subtotal)}</td></tr>
          ${o.discount ? `<tr><td colspan="3" class="text-end text-muted">Discount</td><td class="text-end text-success">-${formatCurrency(o.discount)}</td></tr>` : ""}
          <tr><td colspan="3" class="text-end text-muted">Shipping</td><td class="text-end">${o.shipping ? formatCurrency(o.shipping) : "Free"}</td></tr>
          <tr><td colspan="3" class="text-end fw-bold">Total</td><td class="text-end fw-bold">${formatCurrency(o.total)}</td></tr>
        </tfoot>
      </table>
    </div>
    ${api.isReadOnlySource ? '<p class="small text-muted mt-3 mb-0"><i class="bi bi-info-circle"></i> Using static data.json: status changes last until the page is reloaded. Switch to the mock API to persist them.</p>' : ""}`
  $("#status-select").innerHTML = ORDER_STATUSES.map((s) => `<option ${s === o.status ? "selected" : ""}>${s}</option>`).join("")
}

async function openOrder(id) {
  $("#order-modal-title").textContent = id
  $("#order-modal-body").innerHTML = '<span class="skeleton mb-2"></span><span class="skeleton mb-2"></span><span class="skeleton"></span>'
  modal().show()
  try {
    currentOrder = await api.getOrder(id)
    renderOrderDetail(currentOrder)
  } catch (err) {
    renderError($("#order-modal-body"), err, () => openOrder(id))
  }
}

async function saveStatus() {
  if (!currentOrder) return
  const status = $("#status-select").value
  if (status === currentOrder.status) return modal().hide()
  const btn = $("#save-status")
  btn.disabled = true
  btn.querySelector(".spinner-border").classList.remove("d-none")
  try {
    await api.updateOrderStatus(currentOrder.id, status)
    toast(`${currentOrder.id} marked as ${status}`)
    modal().hide()
    loadOrders()
    loadCounts()
  } catch (err) {
    toast(`Update failed: ${err.message}`, "danger")
  } finally {
    btn.disabled = false
    btn.querySelector(".spinner-border").classList.add("d-none")
  }
}

// ---------------------------------------------------------------- CSV
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`

async function exportCsv() {
  const btn = $("#export-csv")
  btn.disabled = true
  try {
    const { items } = await api.getOrders(buildQuery({ paginate: false }))
    const header = ["Order ID", "Date", "Customer", "City", "Region", "Items", "Payment", "Channel", "Status", "Total (INR)"]
    const rows = items.map((o) => [o.id, o.date.slice(0, 10), o.customerName, o.city, o.region, o.items.length, o.paymentMethod, o.channel, o.status, o.total])
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n")
    const link = document.createElement("a")
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    link.download = `orders-${state.status || "all"}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
    toast(`Exported ${items.length} orders`)
  } catch (err) {
    toast(`Export failed: ${err.message}`, "danger")
  } finally {
    btn.disabled = false
  }
}

// ---------------------------------------------------------------- events
function bindEvents() {
  const resetPage = () => { state.page = 1 }
  $("#search").value = state.q
  $("#search").addEventListener("input", debounce((e) => {
    state.q = e.target.value
    resetPage()
    loadOrders()
  }, 300))

  for (const [id, key] of [["#payment", "payment"], ["#channel", "channel"]]) {
    $(id).addEventListener("change", (e) => {
      state[key] = e.target.value
      resetPage()
      loadOrders()
    })
  }

  $("#page-size").addEventListener("change", (e) => {
    state.limit = Number(e.target.value)
    resetPage()
    loadOrders()
  })

  $("#reset-filters").addEventListener("click", () => {
    Object.assign(state, DEFAULTS, { limit: state.limit })
    $("#search").value = ""
    $("#payment").value = ""
    $("#channel").value = ""
    loadOrders()
    loadCounts()
  })

  $("#status-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-status]")
    if (!btn) return
    state.status = btn.dataset.status
    resetPage()
    loadOrders()
    loadCounts()
  })

  document.querySelector("thead").addEventListener("click", (e) => {
    const th = e.target.closest("th[data-sort]")
    if (!th) return
    const field = th.dataset.sort
    state.order = state.sort === field && state.order === "asc" ? "desc" : "asc"
    state.sort = field
    loadOrders()
  })

  $("#pagination").addEventListener("click", (e) => {
    const link = e.target.closest("[data-page]")
    e.preventDefault()
    if (!link || link.parentElement.classList.contains("disabled")) return
    state.page = Number(link.dataset.page)
    loadOrders()
    document.querySelector(".table-responsive").scrollIntoView({ behavior: "smooth", block: "start" })
  })

  const body = $("#orders-body")
  body.addEventListener("click", (e) => {
    const row = e.target.closest("tr[data-id]")
    if (row) openOrder(row.dataset.id)
  })
  body.addEventListener("keydown", (e) => {
    const row = e.target.closest("tr[data-id]")
    if (row && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault()
      openOrder(row.dataset.id)
    }
  })

  $("#save-status").addEventListener("click", saveStatus)
  $("#export-csv").addEventListener("click", exportCsv)
}

initSourceSwitcher()
bindEvents()
loadOrders()
loadCounts()
