import { Database } from "bun:sqlite"
import path from "path"

const home = process.env.USERPROFILE ?? ""
const db = new Database(path.join(home, ".local", "share", "opencode", "opencode.db"), { readonly: true })
const tables = db.query("select name from sqlite_master where type='table'").all() as { name: string }[]
console.log("tables:", tables.map((t) => t.name).join(","))
const wanted = ["ses_d8dcdd953ffe0487zRF7FpBOn9", "ses_d8ad85028ffenlSPcgSEeh9D9r"]
for (const t of tables) {
  const cols = (db.query(`pragma table_info(${t.name})`).all() as { name: string }[]).map((c) => c.name)
  if (!cols.includes("id")) continue
  if (!cols.includes("directory") && !cols.includes("project_id")) continue
  const rows = db.query(`select * from ${t.name} where id in (?,?)`).all(...wanted) as Record<string, unknown>[]
  if (rows.length) console.log(t.name, JSON.stringify(rows.map((r) => ({ id: r.id, directory: r.directory, title: r.title }))))
}
