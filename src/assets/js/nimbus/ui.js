/**
 * Shared UI helpers: escaping, badges, loading/empty/error states, toasts,
 * the data-source switcher and dark-mode aware chart options.
 */
import { api } from "./api.js"
import { setSource } from "./config.js"

/** Escape text before inserting it into innerHTML. */
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c])
}

export const $ = (selector, root = document) => root.querySelector(selector)

export const STATUS_STYLES = {
  Pending: { color: "warning", icon: "hourglass-split" },
  Processing: { color: "info", icon: "gear" },
  Shipped: { color: "primary", icon: "truck" },
  Delivered: { color: "success", icon: "check2-circle" },
  Cancelled: { color: "danger", icon: "x-circle" },
  Returned: { color: "secondary", icon: "arrow-counterclockwise" },
}
export const ORDER_STATUSES = Object.keys(STATUS_STYLES)

export function statusBadge(status) {
  const { color = "secondary", icon = "circle" } = STATUS_STYLES[status] || {}
  return `<span class="badge bg-${color}-subtle text-${color}-emphasis border border-${color}-subtle">
    <i class="bi bi-${icon} me-1"></i>${escapeHtml(status)}</span>`
}

export const CATEGORY_STYLES = {
  Electronics: { icon: "cpu", color: "#6366f1" },
  Fashion: { icon: "bag-heart", color: "#ec4899" },
  "Home & Kitchen": { icon: "house-heart", color: "#f59e0b" },
  Beauty: { icon: "stars", color: "#a855f7" },
  Sports: { icon: "trophy", color: "#10b981" },
  Books: { icon: "book", color: "#0ea5e9" },
}
export const categoryStyle = (c) => CATEGORY_STYLES[c] || { icon: "box", color: "#64748b" }

// ---------- Loading / empty / error states ------------------------------

export function skeletonRows(rows, cols) {
  const cell = '<td><span class="skeleton"></span></td>'
  return Array.from({ length: rows }, () => `<tr>${cell.repeat(cols)}</tr>`).join("")
}

export function renderEmpty(el, message = "Nothing to show", icon = "inbox") {
  el.innerHTML = `<div class="empty-state"><i class="bi bi-${icon}"></i>${escapeHtml(message)}</div>`
}

/** Error panel with a retry button. */
export function renderError(el, error, onRetry) {
  el.innerHTML = `
    <div class="alert alert-light-danger color-danger d-flex flex-wrap align-items-center gap-2 mb-0" role="alert">
      <i class="bi bi-exclamation-triangle-fill"></i>
      <span class="me-auto">Could not load data: ${escapeHtml(error?.message || error)}</span>
      ${onRetry ? '<button type="button" class="btn btn-sm btn-danger" data-retry>Retry</button>' : ""}
    </div>`
  if (onRetry) el.querySelector("[data-retry]").addEventListener("click", onRetry)
}

// ---------- Toasts (Bootstrap 5 Toast component) ------------------------

export function toast(message, variant = "success") {
  let stack = document.getElementById("toast-stack")
  if (!stack) {
    stack = document.createElement("div")
    stack.id = "toast-stack"
    stack.className = "toast-container position-fixed bottom-0 end-0 p-3"
    document.body.appendChild(stack)
  }
  const el = document.createElement("div")
  el.className = `toast align-items-center text-bg-${variant} border-0`
  el.setAttribute("role", "status")
  el.setAttribute("aria-live", "polite")
  el.innerHTML = `<div class="d-flex"><div class="toast-body">${escapeHtml(message)}</div>
    <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button></div>`
  stack.appendChild(el)
  const instance = window.bootstrap.Toast.getOrCreateInstance(el, { delay: 3500 })
  el.addEventListener("hidden.bs.toast", () => el.remove())
  instance.show()
}

// ---------- Data source switcher ----------------------------------------

/**
 * Wires the data-source dropdown (src/partials/data-source.html) and the
 * footer label so the active source is always visible.
 */
export function initSourceSwitcher() {
  const label = api.source === "api" ? `API: ${api.sourceLabel}` : "Static data.json"
  const icon = api.source === "api" ? "cloud-arrow-down" : "filetype-json"
  const btn = $("#source-toggle")
  if (btn) btn.innerHTML = `<i class="bi bi-${icon} me-1"></i>${escapeHtml(label)}`
  document.querySelectorAll("[data-set-source]").forEach((item) => {
    const value = item.dataset.setSource
    item.classList.toggle("active", value === api.source)
    item.addEventListener("click", (e) => {
      e.preventDefault()
      if (value !== api.source) setSource(value)
    })
  })
  const footer = $("#footer-source")
  if (footer) footer.textContent = `data from ${label}`
}

// ---------- Charts --------------------------------------------------------

export const isDark = () => document.documentElement.getAttribute("data-bs-theme") === "dark"

/** Base ApexCharts options that follow Mazer's light/dark theme. */
export function chartBase() {
  const dark = isDark()
  return {
    chart: { background: "transparent", toolbar: { show: false }, fontFamily: "Nunito, sans-serif", foreColor: dark ? "#9aa4b2" : "#64748b" },
    theme: { mode: dark ? "dark" : "light" },
    grid: { borderColor: dark ? "#2b2f3a" : "#e9edf3", strokeDashArray: 4 },
    tooltip: { theme: dark ? "dark" : "light" },
    dataLabels: { enabled: false },
  }
}

/** Run `callback` whenever Mazer's dark-mode toggle flips the theme. */
export function onThemeChange(callback) {
  new MutationObserver(callback).observe(document.documentElement, { attributes: true, attributeFilter: ["data-bs-theme"] })
}

export function debounce(fn, ms = 250) {
  let t
  return (...args) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...args), ms)
  }
}
