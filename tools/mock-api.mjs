/**
 * Starts json-server on a working copy of the sample data.
 *
 * json-server writes PATCH/POST changes back to its database file, so it is
 * pointed at .mock/db.json (git-ignored) instead of the committed data.json.
 * Delete .mock/ to reset the API to the original sample data.
 *
 * Usage: npm run mock-api   (PORT=4000 npm run mock-api to change the port)
 */
import { copyFileSync, existsSync, mkdirSync } from "fs"
import { spawn } from "child_process"
import { createRequire } from "module"
import { dirname, resolve } from "path"
import { fileURLToPath } from "url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const source = resolve(root, "src/static/data/data.json")
const db = resolve(root, ".mock/db.json")
const port = process.env.PORT || "3001"

if (!existsSync(db)) {
  mkdirSync(dirname(db), { recursive: true })
  copyFileSync(source, db)
  console.log("Created .mock/db.json from src/static/data/data.json")
}

const bin = createRequire(import.meta.url).resolve("json-server/lib/cli/bin.js")
const child = spawn(process.execPath, [bin, "--watch", db, "--port", port], { stdio: "inherit" })
child.on("exit", (code) => process.exit(code ?? 0))
