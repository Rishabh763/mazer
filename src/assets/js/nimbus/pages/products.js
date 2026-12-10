/**
 * Products page controller.
 *
 * The catalogue is small, so it is fetched once and filtered client-side.
 * Sales figures are joined in from orders (productSales) because the product
 * records themselves only hold catalogue and stock data.
 */
import { api } from "../api.js"
import { productSales, stockState } from "../analytics.js"
import { formatCurrency, formatNumber } from "../format.js"
import { $, escapeHtml, categoryStyle, renderError, renderEmpty, debounce, initSourceSwitcher } from "../ui.js"

const params = new URLSearchParams(window.location.search)
const state = {
  products: [],
  q: "",
  category: params.get("category") || "",
  stock: params.get("stock") || "",
  sort: "revenue",
}

const SORTERS = {
  revenue: (a, b) => b.revenue - a.revenue,
  units: (a, b) => b.units - a.units,
  "price-asc": (a, b) => a.price - b.price,
  "price-desc": (a, b) => b.price - a.price,
  rating: (a, b) => b.rating - a.rating,
  stock: (a, b) => a.stock - b.stock,
}

const STOCK_BADGE = {
  in: ["success", "In stock"],
  low: ["warning", "Low stock"],
  out: ["danger", "Out of stock"],
}

function stars(rating) {
  const full = Math.floor(rating)
  const half = rating - full >= 0.5
  return `<span class="text-warning" aria-label="Rated ${rating} out of 5">${
    '<i class="bi bi-star-fill"></i>'.repeat(full)}${half ? '<i class="bi bi-star-half"></i>' : ""}${
    '<i class="bi bi-star"></i>'.repeat(5 - full - (half ? 1 : 0))}</span>`
}

function matches(p) {
  const needle = state.q.trim().toLowerCase()
  if (needle && !`${p.name} ${p.sku}`.toLowerCase().includes(needle)) return false
  if (state.category && p.category !== state.category) return false
  if (state.stock === "low" && p.stockState === "in") return false
  if (state.stock && state.stock !== "low" && p.stockState !== state.stock) return false
  return true
}

function renderStats() {
  const ps = state.products
  const value = ps.reduce((s, p) => s + p.price * p.stock, 0)
  const low = ps.filter((p) => p.stockState === "low").length
  const out = ps.filter((p) => p.stockState === "out").length
  const cards = [
    { label: "Active SKUs", value: formatNumber(ps.length), icon: "box-seam", color: "indigo" },
    { label: "Inventory Value", value: formatCurrency(value, { compact: true }), icon: "currency-rupee", color: "teal" },
    { label: "Low Stock", value: formatNumber(low), icon: "exclamation-triangle", color: "amber", stock: "low" },
    { label: "Out of Stock", value: formatNumber(out), icon: "x-octagon", color: "rose", stock: "out" },
  ]
  $("#inventory-stats").innerHTML = cards.map((c) => `
    <div class="col-6 col-xl-3">
      <div class="card kpi-card ${c.stock ? "cursor-pointer" : ""}" ${c.stock ? `data-stock="${c.stock}" role="button" tabindex="0" title="Show ${c.label.toLowerCase()} items"` : ""}>
        <div class="card-body d-flex align-items-center gap-3">
          <div class="stats-icon ${c.color}"><i class="bi bi-${c.icon} fs-4 d-flex"></i></div>
          <div><div class="kpi-label">${c.label}</div><div class="kpi-value mb-0">${c.value}</div></div>
        </div>
      </div>
    </div>`).join("")
}

function renderGrid() {
  const list = state.products.filter(matches).sort(SORTERS[state.sort])
  $("#product-count").textContent = `${list.length} of ${state.products.length} products`
  const grid = $("#product-grid")
  if (!list.length) {
    grid.innerHTML = '<div class="col-12"><div class="card"><div class="card-body" id="no-products"></div></div></div>'
    return renderEmpty($("#no-products"), "No products match these filters", "search")
  }
  grid.innerHTML = list.map((p) => {
    const { icon, color } = categoryStyle(p.category)
    const [badgeColor, badgeText] = STOCK_BADGE[p.stockState]
    // Stock bar is relative to 3x the reorder level, a rough "healthy" level.
    const healthy = p.reorderLevel * 3
    const stockPct = Math.min(100, (p.stock / healthy) * 100)
    return `
    <div class="col-12 col-sm-6 col-lg-4 col-xxl-3">
      <article class="card product-tile mb-0">
        <div class="card-body d-flex flex-column">
          <div class="product-thumb" style="background:${color}1f;color:${color}"><i class="bi bi-${icon}"></i></div>
          <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
            <small class="text-muted">${escapeHtml(p.category)} &middot; ${escapeHtml(p.sku)}</small>
            <span class="badge bg-${badgeColor}-subtle text-${badgeColor}-emphasis">${badgeText}</span>
          </div>
          <h6 class="product-name">${escapeHtml(p.name)}</h6>
          <div class="d-flex justify-content-between align-items-center mb-2">
            <span class="fs-5 fw-extrabold tabular">${formatCurrency(p.price)}</span>
            <small>${stars(p.rating)} <span class="text-muted">${p.rating}</span></small>
          </div>
          <div class="mt-auto">
            <div class="d-flex justify-content-between small text-muted mb-1">
              <span>Stock: <strong class="text-body">${p.stock}</strong></span><span>Reorder at ${p.reorderLevel}</span>
            </div>
            <div class="progress mb-3" style="height:6px" role="progressbar" aria-label="Stock level" aria-valuenow="${p.stock}" aria-valuemin="0" aria-valuemax="${healthy}">
              <div class="progress-bar bg-${badgeColor}" style="width:${stockPct}%"></div>
            </div>
            <div class="d-flex justify-content-between small border-top pt-2">
              <span class="text-muted">${formatNumber(p.units)} sold</span>
              <span class="fw-bold">${formatCurrency(p.revenue, { compact: true })} revenue</span>
            </div>
          </div>
        </div>
      </article>
    </div>`
  }).join("")
}

async function load() {
  $("#products-error").innerHTML = ""
  try {
    const [products, orders] = await Promise.all([api.getProducts(), api.getAllOrders()])
    const sales = productSales(orders)
    state.products = products.map((p) => ({
      ...p,
      ...(sales.get(p.id) || { units: 0, revenue: 0 }),
      stockState: stockState(p),
    }))
    const categories = [...new Set(products.map((p) => p.category))].sort()
    $("#category").innerHTML = '<option value="">All categories</option>' +
      categories.map((c) => `<option ${c === state.category ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")
    renderStats()
    renderGrid()
  } catch (err) {
    console.error(err)
    $("#product-grid").innerHTML = ""
    renderError($("#products-error"), err, load)
  }
}

function bindEvents() {
  $("#stock").value = state.stock
  $("#product-search").addEventListener("input", debounce((e) => { state.q = e.target.value; renderGrid() }, 200))
  $("#category").addEventListener("change", (e) => { state.category = e.target.value; renderGrid() })
  $("#stock").addEventListener("change", (e) => { state.stock = e.target.value; renderGrid() })
  $("#product-sort").addEventListener("change", (e) => { state.sort = e.target.value; renderGrid() })

  // Clicking the Low / Out of stock KPI cards applies that filter.
  const applyStockCard = (e) => {
    const card = e.target.closest("[data-stock]")
    if (!card) return
    state.stock = card.dataset.stock
    $("#stock").value = state.stock
    renderGrid()
    $("#product-filters").scrollIntoView({ behavior: "smooth", block: "center" })
  }
  $("#inventory-stats").addEventListener("click", applyStockCard)
  $("#inventory-stats").addEventListener("keydown", (e) => { if (e.key === "Enter") applyStockCard(e) })
}

initSourceSwitcher()
bindEvents()
load()
