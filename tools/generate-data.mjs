/**
 * Sample data generator for the Nimbus Commerce dashboard.
 *
 * Produces src/static/data/data.json, which is:
 *   - fetched directly by the front end in "json" mode, and
 *   - served as a REST API by json-server in "api" mode (npm run mock-api).
 *
 * The generator is seeded, so running it again yields the same file.
 * Usage: node tools/generate-data.mjs
 */
import { writeFileSync, mkdirSync } from "fs"
import { dirname, resolve } from "path"
import { fileURLToPath } from "url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, "../src/static/data/data.json")

// ---- Seeded PRNG (mulberry32) so the dataset is reproducible ----
let seed = 20261210
const rand = () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)]
const between = (min, max) => Math.floor(rand() * (max - min + 1)) + min
const weighted = (entries) => {
  const total = entries.reduce((s, [, w]) => s + w, 0)
  let r = rand() * total
  for (const [value, w] of entries) {
    if ((r -= w) < 0) return value
  }
  return entries[entries.length - 1][0]
}
const pad = (n, len) => String(n).padStart(len, "0")

// Data is anchored to a fixed "today" so charts look the same on every run.
const TODAY = new Date("2026-12-10T18:00:00+05:30")
const DAY = 24 * 60 * 60 * 1000

// ---- Products ----
const catalogue = {
  Electronics: [
    ["Wireless Earbuds Pro", 3499], ["Smart Watch S2", 5999], ["Bluetooth Speaker Mini", 1899],
    ["Power Bank 20000mAh", 1499], ["USB-C Hub 7-in-1", 2299], ["Mechanical Keyboard", 4299],
    ["Noise Cancelling Headphones", 8999], ["Webcam 1080p", 2499],
  ],
  Fashion: [
    ["Classic Denim Jacket", 2799], ["Cotton Kurta Set", 1599], ["Running Sneakers", 3299],
    ["Leather Wallet", 899], ["Aviator Sunglasses", 1299], ["Linen Shirt", 1399],
    ["Canvas Backpack", 1799],
  ],
  "Home & Kitchen": [
    ["Cast Iron Skillet", 1699], ["Ceramic Dinner Set", 2999], ["Air Fryer 4L", 5499],
    ["Bamboo Cutting Board", 599], ["Pour-over Coffee Kit", 1999], ["Cotton Bedsheet Set", 1499],
    ["Table Lamp", 1199],
  ],
  Beauty: [
    ["Vitamin C Serum", 799], ["Sunscreen SPF 50", 549], ["Herbal Hair Oil", 399],
    ["Matte Lipstick Trio", 999], ["Beard Grooming Kit", 1299],
  ],
  Sports: [
    ["Yoga Mat 6mm", 999], ["Adjustable Dumbbells", 4999], ["Cricket Bat English Willow", 6499],
    ["Football Size 5", 899], ["Resistance Bands Set", 699], ["Cycling Gloves", 599],
  ],
  Books: [
    ["Atomic Habits (Paperback)", 499], ["Clean Code", 899], ["The Psychology of Money", 399],
    ["Designing Data-Intensive Apps", 1499], ["Ikigai", 349],
  ],
}
const categoryCodes = { Electronics: "ELE", Fashion: "FAS", "Home & Kitchen": "HOM", Beauty: "BEA", Sports: "SPO", Books: "BOO" }

const products = []
let pid = 1
for (const [category, items] of Object.entries(catalogue)) {
  for (const [name, price] of items) {
    const reorderLevel = between(10, 25)
    products.push({
      id: pid,
      sku: `${categoryCodes[category]}-${pad(pid, 4)}`,
      name,
      category,
      price,
      stock: weighted([[between(0, 0), 1], [between(1, reorderLevel), 3], [between(reorderLevel + 1, 220), 10]]),
      reorderLevel,
      rating: Math.round((3.4 + rand() * 1.6) * 10) / 10,
      status: "active",
    })
    pid++
  }
}

// ---- Customers ----
const firstNames = ["Aarav", "Vivaan", "Aditya", "Ananya", "Diya", "Ishaan", "Kavya", "Rohan", "Saanvi", "Arjun",
  "Meera", "Kabir", "Priya", "Neha", "Rahul", "Sneha", "Vikram", "Pooja", "Aditi", "Karan", "Riya", "Siddharth",
  "Tanvi", "Nikhil", "Isha", "Manav", "Zara", "Farhan", "Simran", "Harsh"]
const lastNames = ["Sharma", "Patel", "Iyer", "Reddy", "Nair", "Gupta", "Mehta", "Kulkarni", "Desai", "Singh",
  "Joshi", "Khan", "Banerjee", "Chopra", "Menon", "Rao", "Shetty", "Malhotra", "Pillai", "Verma"]
const cities = [
  ["Mumbai", "Maharashtra", "West"], ["Pune", "Maharashtra", "West"], ["Ahmedabad", "Gujarat", "West"],
  ["Delhi", "Delhi", "North"], ["Jaipur", "Rajasthan", "North"], ["Lucknow", "Uttar Pradesh", "North"],
  ["Bengaluru", "Karnataka", "South"], ["Chennai", "Tamil Nadu", "South"], ["Hyderabad", "Telangana", "South"],
  ["Kochi", "Kerala", "South"], ["Kolkata", "West Bengal", "East"], ["Bhubaneswar", "Odisha", "East"],
  ["Guwahati", "Assam", "East"],
]
const cityWeights = cities.map((c) => [c, ["Mumbai", "Bengaluru", "Delhi"].includes(c[0]) ? 4 : ["Pune", "Hyderabad", "Chennai"].includes(c[0]) ? 2.5 : 1])

const customers = []
const usedNames = new Set()
for (let i = 1; i <= 140; i++) {
  let name
  do { name = `${pick(firstNames)} ${pick(lastNames)}` } while (usedNames.has(name))
  usedNames.add(name)
  const [city, state, region] = weighted(cityWeights)
  const joined = new Date(TODAY.getTime() - between(20, 720) * DAY)
  customers.push({
    id: i,
    name,
    email: `${name.toLowerCase().replace(" ", ".")}${between(1, 99)}@example.com`,
    city,
    state,
    region,
    segment: weighted([["Regular", 6], ["New", 3], ["VIP", 1]]),
    joinedAt: joined.toISOString().slice(0, 10),
  })
}

// ---- Orders ----
// Volume grows over the year with a festive bump in Oct/Nov (Diwali season).
const seasonality = (date) => {
  const m = date.getMonth()
  const festive = m === 9 || m === 10 ? 1.6 : m === 11 ? 1.25 : 1
  const monthsAgo = (TODAY - date) / (30 * DAY)
  const growth = 1 + (12 - Math.min(monthsAgo, 12)) * 0.035
  const weekend = [0, 6].includes(date.getDay()) ? 1.3 : 1
  return festive * growth * weekend
}
const statusFor = (ageDays) => {
  if (ageDays <= 2) return weighted([["Pending", 5], ["Processing", 4], ["Cancelled", 0.3]])
  if (ageDays <= 4) return weighted([["Processing", 3], ["Shipped", 5], ["Cancelled", 0.4]])
  if (ageDays <= 8) return weighted([["Shipped", 3], ["Delivered", 6], ["Cancelled", 0.4], ["Returned", 0.2]])
  return weighted([["Delivered", 20], ["Cancelled", 1.2], ["Returned", 1]])
}

const orders = []
let oid = 10001
for (let d = 364; d >= 0; d--) {
  const day = new Date(TODAY.getTime() - d * DAY)
  const count = Math.round(seasonality(day) * (1.3 + rand() * 2))
  for (let k = 0; k < count; k++) {
    const customer = pick(customers)
    const lineCount = weighted([[1, 6], [2, 3], [3, 1]])
    const items = []
    const used = new Set()
    for (let l = 0; l < lineCount; l++) {
      let p
      do { p = pick(products) } while (used.has(p.id))
      used.add(p.id)
      items.push({ productId: p.id, name: p.name, qty: weighted([[1, 8], [2, 2], [3, 0.5]]), price: p.price })
    }
    const subtotal = items.reduce((s, it) => s + it.qty * it.price, 0)
    const discount = rand() < 0.25 ? Math.round(subtotal * pick([0.05, 0.1, 0.15])) : 0
    const shipping = subtotal - discount >= 999 ? 0 : 79
    const when = new Date(day.getTime() - between(0, 14 * 60) * 60 * 1000)
    orders.push({
      id: `ORD-${oid++}`,
      customerId: customer.id,
      customerName: customer.name,
      city: customer.city,
      region: customer.region,
      date: when.toISOString(),
      items,
      subtotal,
      discount,
      shipping,
      total: subtotal - discount + shipping,
      status: statusFor(d),
      paymentMethod: weighted([["UPI", 6], ["Card", 3], ["COD", 2], ["Net Banking", 1]]),
      channel: weighted([["Website", 5], ["Mobile App", 4], ["Marketplace", 2]]),
    })
  }
}
orders.reverse() // newest first

// ---- Activities (latest events for the feed) ----
const activities = []
const recent = orders.slice(0, 40)
let aid = 1
for (const o of recent.slice(0, 6)) {
  activities.push({ id: aid++, type: "order", message: `New order ${o.id} from ${o.customerName}`, amount: o.total, timestamp: o.date })
}
for (const p of products.filter((p) => p.stock <= p.reorderLevel).slice(0, 3)) {
  activities.push({ id: aid++, type: "stock", message: `${p.name} is running low (${p.stock} left)`, timestamp: new Date(TODAY.getTime() - between(1, 30) * 3600 * 1000).toISOString() })
}
for (const o of recent.filter((o) => o.status === "Cancelled").slice(0, 2)) {
  activities.push({ id: aid++, type: "cancel", message: `${o.customerName} cancelled ${o.id}`, amount: o.total, timestamp: o.date })
}
for (const c of customers.slice(0, 2)) {
  activities.push({ id: aid++, type: "customer", message: `${c.name} signed up from ${c.city}`, timestamp: new Date(TODAY.getTime() - between(2, 40) * 3600 * 1000).toISOString() })
}
activities.sort((a, b) => b.timestamp.localeCompare(a.timestamp))

const data = {
  meta: {
    store: "Nimbus Commerce",
    currency: "INR",
    locale: "en-IN",
    referenceDate: TODAY.toISOString(),
    monthlyRevenueTarget: 650000,
  },
  products,
  customers,
  orders,
  activities,
}

mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, JSON.stringify(data, null, 1))
console.log(`Wrote ${OUT}: ${products.length} products, ${customers.length} customers, ${orders.length} orders, ${activities.length} activities`)
