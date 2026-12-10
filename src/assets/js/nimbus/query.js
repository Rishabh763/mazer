/**
 * In-memory query engine (no DOM, no network), shared by the JSON adapter
 * and by tools/check-analytics.mjs.
 */
/**
 * Shared query engine. Mirrors the json-server conventions used by
 * HttpAdapter so both sources return identical results.
 *
 * @param {object[]} rows
 * @param {{q?:string, searchFields?:string[], filters?:object, sort?:string,
 *          order?:'asc'|'desc', page?:number, limit?:number}} query
 */
export function applyQuery(rows, query = {}) {
  const { q, searchFields = [], filters = {}, sort, order = "asc", page, limit } = query
  let result = rows

  for (const [field, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === "") continue
    result = result.filter((row) => String(row[field]) === String(value))
  }

  if (q && q.trim()) {
    const needle = q.trim().toLowerCase()
    result = result.filter((row) =>
      searchFields.some((f) => String(row[f] ?? "").toLowerCase().includes(needle))
    )
  }

  if (sort) {
    const dir = order === "desc" ? -1 : 1
    result = [...result].sort((a, b) => {
      const x = a[sort]
      const y = b[sort]
      if (typeof x === "number" && typeof y === "number") return (x - y) * dir
      return String(x).localeCompare(String(y), undefined, { numeric: true }) * dir
    })
  }

  const total = result.length
  if (page && limit) {
    const start = (page - 1) * limit
    result = result.slice(start, start + limit)
  }
  return { items: result, total }
}
