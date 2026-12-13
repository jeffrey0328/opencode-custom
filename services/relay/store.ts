import { Database } from "bun:sqlite"
import { createHash, randomBytes } from "node:crypto"

const token = () => randomBytes(32).toString("base64url")
const digest = (value: string) => createHash("sha256").update(value).digest("hex")

export function directory(file: string) {
  const db = new Database(file, { create: true, strict: true })
  db.exec(`
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, name TEXT NOT NULL, secret TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS invitations(code TEXT PRIMARY KEY, device TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS grants(phone TEXT, device TEXT, PRIMARY KEY(phone,device));
    CREATE TABLE IF NOT EXISTS visitor_metadata(phone TEXT, device TEXT, name TEXT, kind TEXT, PRIMARY KEY(phone,device));
  `)
  const known = db.query("SELECT 1 FROM grants WHERE phone=? LIMIT 1")
  return {
    close: () => db.close(),
    enroll(name: string) {
      const code = token()
      db.run("INSERT INTO devices VALUES(?,?,?)", [crypto.randomUUID(), name, digest(code)])
      return code
    },
    identify(code: string) {
      return db.query<{ id: string }, [string]>("SELECT id FROM devices WHERE secret=?").get(digest(code))?.id
    },
    invite(device: string) {
      const code = token()
      db.run("DELETE FROM invitations WHERE expires<=? OR device=?", [Date.now(), device])
      db.run("INSERT INTO invitations VALUES(?,?,?)", [digest(code), device, Date.now() + 120_000])
      return code
    },
    redeem: db.transaction((code: string, current: string, visitor?: { name?: string; kind?: string }) => {
      const row = db
        .query<
          { device: string },
          [string, number]
        >("DELETE FROM invitations WHERE code=? AND expires>? RETURNING device")
        .get(digest(code), Date.now())
      if (!row) return
      const phone = current && known.get(digest(current)) ? current : token()
      db.run("INSERT OR IGNORE INTO grants VALUES(?,?)", [digest(phone), row.device])
      if (visitor?.kind === "desktop") {
        db.run("INSERT OR REPLACE INTO visitor_metadata VALUES(?,?,?,?)", [
          digest(phone),
          row.device,
          visitor.name ?? null,
          visitor.kind,
        ])
      }
      return phone
    }),
    list(phone: string) {
      return db
        .query<
          { id: string; name: string },
          [string]
        >("SELECT id,name FROM devices JOIN grants ON device=id WHERE phone=? ORDER BY grants.rowid")
        .all(digest(phone))
    },
    allowed(phone: string, device: string) {
      return !!db.query("SELECT 1 FROM grants WHERE phone=? AND device=?").get(digest(phone), device)
    },
    revoke(phone: string, device: string) {
      db.run("DELETE FROM grants WHERE phone=? AND device=?", [digest(phone), device])
      db.run("DELETE FROM visitor_metadata WHERE phone=? AND device=?", [digest(phone), device])
    },
    visitors(device: string) {
      return db
        .query<{ id: string; name: string | null; kind: string | null }, [string]>(
          "SELECT grants.phone AS id, visitor_metadata.name, visitor_metadata.kind FROM grants LEFT JOIN visitor_metadata ON grants.phone=visitor_metadata.phone AND grants.device=visitor_metadata.device WHERE grants.device=? ORDER BY grants.rowid",
        )
        .all(device)
        .map((row) => ({
          id: row.id,
          ...(row.name === null ? {} : { name: row.name }),
          ...(row.kind === null ? {} : { kind: row.kind }),
        }))
    },
    revokeVisitor(device: string, id: string) {
      const removed = db.query("DELETE FROM grants WHERE device=? AND phone=? RETURNING phone").get(device, id) !== null
      db.run("DELETE FROM visitor_metadata WHERE device=? AND phone=?", [device, id])
      return removed
    },
    visitorID(phone: string) {
      return digest(phone)
    },
  }
}
