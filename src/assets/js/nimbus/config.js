/**
 * Runtime configuration for the data layer.
 *
 * The data source can be chosen three ways (first match wins):
 *   1. URL query:      ?source=api  or  ?source=json   (also ?apiBase=http://host:port)
 *   2. localStorage:   remembered from the last switch in the UI
 *   3. Default:        "json" (static data/data.json, works with no backend)
 */
const SOURCE_KEY = "nimbus:source"
const API_BASE_KEY = "nimbus:apiBase"
const DEFAULT_API_BASE = "http://localhost:3001"

// localStorage can throw (privacy mode, sandboxed iframes), so wrap every access.
const storage = {
  get(key) {
    try { return localStorage.getItem(key) } catch { return null }
  },
  set(key, value) {
    try { localStorage.setItem(key, value) } catch { /* not persisted, still works for this page */ }
  },
}

const params = new URLSearchParams(window.location.search)
const querySource = params.get("source")
const queryApiBase = params.get("apiBase")

if (querySource === "api" || querySource === "json") storage.set(SOURCE_KEY, querySource)
if (queryApiBase) storage.set(API_BASE_KEY, queryApiBase)

const storedSource = storage.get(SOURCE_KEY)

export const config = Object.freeze({
  source: storedSource === "api" ? "api" : "json",
  jsonUrl: "data/data.json",
  apiBase: (storage.get(API_BASE_KEY) || DEFAULT_API_BASE).replace(/\/$/, ""),
  // Small artificial delay in JSON mode so loading states are visible and
  // the UI behaves the same way it would against a real network.
  simulatedLatencyMs: 350,
  requestTimeoutMs: 8000,
})

/** Switch data source and reload so every component re-fetches. */
export function setSource(source) {
  storage.set(SOURCE_KEY, source)
  const url = new URL(window.location.href)
  url.searchParams.delete("source")
  window.location.href = url.toString()
}
