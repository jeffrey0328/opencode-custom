import { expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { directory } from "./store"

test("peek reads a valid invitation's device without consuming it, and redemption still spends it once", () => {
  const db = directory(":memory:")
  try {
    const owner = db.identify(db.enroll("owner"))!
    const code = db.invite(owner)
    expect(db.peek(code)).toBe(owner)
    // Reading it twice leaves it redeemable exactly once, as the approval flow needs.
    expect(db.peek(code)).toBe(owner)
    expect(db.redeem(code, "")).toBeTruthy()
    expect(db.peek(code)).toBeUndefined()
    expect(db.redeem(code, "")).toBeUndefined()
  } finally {
    db.close()
  }
})

test("upgrades a legacy database and preserves old and desktop grants", async () => {
  const folder = await mkdtemp(join(tmpdir(), "relay-store-"))
  const file = join(folder, "relay.sqlite")
  const legacy = new Database(file)
  legacy.exec(`
    CREATE TABLE devices(id TEXT PRIMARY KEY, name TEXT NOT NULL, secret TEXT UNIQUE NOT NULL);
    CREATE TABLE invitations(code TEXT PRIMARY KEY, device TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE grants(phone TEXT, device TEXT, PRIMARY KEY(phone,device));
  `)
  legacy.close()
  const db = directory(file)
  try {
    const owner = db.identify(db.enroll("owner"))!
    const old = db.redeem(db.invite(owner), "")!
    const desktop = db.redeem(db.invite(owner), "", { name: "Laptop", kind: "desktop" })!
    expect(db.visitors(owner)).toEqual([
      { id: db.visitorID(old) },
      { id: db.visitorID(desktop), name: "Laptop", kind: "desktop" },
    ])
    expect(db.redeem(db.invite(owner), desktop)).toBe(desktop)
    expect(db.visitors(owner)[1]).toEqual({ id: db.visitorID(desktop), name: "Laptop", kind: "desktop" })
    expect(db.revokeVisitor(owner, db.visitorID(desktop))).toBe(true)
    expect(db.allowed(old, owner)).toBe(true)
    expect(db.allowed(desktop, owner)).toBe(false)
  } finally {
    db.close()
    await rm(folder, { recursive: true, force: true })
  }
})
