/**
 * Data access layer.
 *
 * Pages never call fetch() directly. They call the `api` object below, which
 * delegates to one of two adapters with an identical interface:
 *
 *   JsonAdapter  - downloads data/data.json once, then answers every query in
 *                  memory (filter / search / sort / paginate).
 *   HttpAdapter  - talks to a REST API (json-server in development) and maps
 *                  the same query object onto URL parameters.
 *
 * Because both adapters return { items, total }, a page works unchanged
 * whether the data is a static file or a live endpoint.
 */
import { config } from "./config.js"
import { applyQuery } from "./query.js"

export class ApiError extends Error {
  constructor(message, { status = 0, url = "" } = {}) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.url = url
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** fetch() wrapper with timeout and consistent errors. */
async function request(url, { method = "GET", body, timeout = config.requestTimeoutMs } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
    if (!res.ok) throw new ApiError(`Request failed with status ${res.status}`, { status: res.status, url })
    return { data: await res.json(), headers: res.headers }
  } catch (err) {
    if (err instanceof ApiError) throw err
    const reason = err.name === "AbortError" ? "Request timed out" : "Network error, is the server running?"
    throw new ApiError(reason, { url })
  } finally {
    clearTimeout(timer)
  }
}

class JsonAdapter {
  constructor(url, latency) {
    this.url = url
    this.latency = latency
    this.cache = null
  }

  label() { return "data.json" }

  // Cache the promise (not the value) so parallel callers share one download.
  db() {
    if (!this.cache) {
      this.cache = request(this.url).then((r) => r.data)
      this.cache.catch(() => { this.cache = null }) // allow retry after failure
    }
    return this.cache
  }

  async meta() {
    const db = await this.db()
    await delay(this.latency)
    return db.meta
  }

  async list(resource, query) {
    const db = await this.db()
    await delay(this.latency)
    if (!Array.isArray(db[resource])) throw new ApiError(`Unknown resource "${resource}"`)
    return applyQuery(db[resource], query)
  }

  async get(resource, id) {
    const db = await this.db()
    const item = db[resource]?.find((r) => String(r.id) === String(id))
    if (!item) throw new ApiError(`${resource}/${id} not found`, { status: 404 })
    return item
  }

  // Changes live in memory only (a static file cannot be written to).
  async patch(resource, id, changes) {
    const item = await this.get(resource, id)
    await delay(this.latency)
    Object.assign(item, changes)
    return item
  }
}

class HttpAdapter {
  constructor(base) {
    this.base = base
  }

  label() { return this.base.replace(/^https?:\/\//, "") }

  async meta() {
    return (await request(`${this.base}/meta`)).data
  }

  async list(resource, query = {}) {
    const { q, filters = {}, sort, order, page, limit } = query
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(filters)) {
      if (v !== undefined && v !== null && v !== "") params.set(k, v)
    }
    if (q && q.trim()) params.set("q", q.trim())
    if (sort) {
      params.set("_sort", sort)
      params.set("_order", order || "asc")
    }
    if (page && limit) {
      params.set("_page", page)
      params.set("_limit", limit)
    }
    const qs = params.toString()
    const { data, headers } = await request(`${this.base}/${resource}${qs ? `?${qs}` : ""}`)
    // json-server reports the unpaginated count in X-Total-Count.
    const total = Number(headers.get("X-Total-Count")) || data.length
    return { items: data, total }
  }

  async get(resource, id) {
    return (await request(`${this.base}/${resource}/${encodeURIComponent(id)}`)).data
  }

  async patch(resource, id, changes) {
    return (await request(`${this.base}/${resource}/${encodeURIComponent(id)}`, { method: "PATCH", body: changes })).data
  }
}

const adapter = config.source === "api"
  ? new HttpAdapter(config.apiBase)
  : new JsonAdapter(config.jsonUrl, config.simulatedLatencyMs)

const ORDER_SEARCH_FIELDS = ["id", "customerName", "city"]

/** Public API used by every page. */
export const api = {
  source: config.source,
  sourceLabel: adapter.label(),
  /** True when writes are only kept in memory (JSON mode). */
  isReadOnlySource: config.source !== "api",

  getMeta: () => adapter.meta(),

  /** Paginated / filtered orders: { items, total } */
  getOrders: (query = {}) => adapter.list("orders", { searchFields: ORDER_SEARCH_FIELDS, ...query }),
  /** Every order (used for analytics). */
  getAllOrders: async () => (await adapter.list("orders")).items,
  getOrder: (id) => adapter.get("orders", id),
  updateOrderStatus: (id, status) => adapter.patch("orders", id, { status }),

  getProducts: async () => (await adapter.list("products")).items,
  getCustomers: async () => (await adapter.list("customers")).items,
  getActivities: async () => (await adapter.list("activities", { sort: "timestamp", order: "desc" })).items,
}
