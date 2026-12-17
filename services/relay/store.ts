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
  // Devices enrolled through the open endpoint remember the source IP, which caps how many devices one IP holds.
  // Manual CLI enrollments keep no origin and never count against an IP.
  const hasOrigin = db.query("SELECT 1 FROM pragma_table_info('devices') WHERE name='origin'").get()
  if (!hasOrigin) db.run("ALTER TABLE devices ADD COLUMN origin TEXT")
  const known = db.query("SELECT 1 FROM grants WHERE phone=? LIMIT 1")
  let open = true
  return {
    close: () => {
      open = false
      db.close()
    },
    /** Whether the database is still open; the hub's revoke poll stops once it closes. */
    isOpen: () => open,
    enroll(name: string, origin?: string) {
      const code = token()
      db.run("INSERT INTO devices(id, name, secret, origin) VALUES(?,?,?,?)", [
        crypto.randomUUID(),
        name,
        digest(code),
        origin ?? null,
      ])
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
    /** The device a valid, unexpired invitation belongs to, without consuming it; approval is what consumes it. */
    peek(code: string) {
      return db
        .query<{ device: string }, [string, number]>("SELECT device FROM invitations WHERE code=? AND expires>?")
        .get(digest(code), Date.now())?.device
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
      // Every visitor kind names itself when it asks: the device's confirmation shows it, and the visitors list keeps it.
      if (visitor?.kind) {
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
    /** How many devices one source IP has enrolled through the open endpoint. */
    deviceCount(origin: string) {
      return db.query<{ count: number }, [string]>("SELECT count(*) AS count FROM devices WHERE origin=?").get(origin)!.count
    },
    /** Every device id still held in the store, for the hub's revoke poll. */
    deviceIDs() {
      return new Set(
        db
          .query<{ id: string }, []>("SELECT id FROM devices")
          .all()
          .map((row) => row.id),
      )
    },
    /** Every device with its name, for the governance CLI. */
    listDevices() {
      return db.query<{ id: string; name: string }, []>("SELECT id, name FROM devices ORDER BY rowid").all()
    },
    /** Remove a device outright, the way the governance CLI revokes it: its credential stops identifying and its grants go. */
    revokeDevice(id: string) {
      const removed = db.query("DELETE FROM devices WHERE id=? RETURNING id").get(id) !== null
      db.run("DELETE FROM grants WHERE device=?", [id])
      db.run("DELETE FROM visitor_metadata WHERE device=?", [id])
      db.run("DELETE FROM invitations WHERE device=?", [id])
      return removed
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
