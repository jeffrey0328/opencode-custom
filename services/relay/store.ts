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
    redeem: db.transaction((code: string, current: string) => {
      const row = db
        .query<
          { device: string },
          [string, number]
        >("DELETE FROM invitations WHERE code=? AND expires>? RETURNING device")
        .get(digest(code), Date.now())
      if (!row) return
      const phone = current && known.get(digest(current)) ? current : token()
      db.run("INSERT OR IGNORE INTO grants VALUES(?,?)", [digest(phone), row.device])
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
    },
  }
}
