import { createServer, request } from "node:http"
import net from "node:net"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { watch } from "node:fs"
import path from "node:path"
import { hub } from "../../services/relay/hub"
import { directory } from "../../services/relay/store"
import { connect } from "../../services/relay/device"

const base = process.argv[2]
if (!base || !path.isAbsolute(base) || !path.basename(base).startsWith("bean-devices-")) throw Error("Isolated root required")
// --visitors-only serves the relay and its two mock authorizations without pairing an office server.
const visitorsOnly = process.argv.includes("--visitors-only")
const root = path.join(base, "relay34")
await mkdir(root)
const db = directory(":memory:")
const owner = db.enroll("本机")
await writeFile(path.join(root, "owner.key"), owner)
const self = db.identify(owner)!
const phone = db.redeem(db.invite(self), "")!
db.redeem(db.invite(self), "", { kind: "desktop", name: "书房笔记本" })
let registration: { url: string; password: string } | undefined
let key: string | undefined
if (!visitorsOnly) {
  const remote = path.join(base, "office")
  registration = await Bun.file(path.join(remote, "desktop/opencode/service-local.json")).json()
  if (new URL(registration!.url).hostname !== "127.0.0.1") throw Error("Only isolated loopback instances may be paired")
  key = db.enroll("办公室电脑")
}
const proxy = createServer((req, res) => {
  const forward = request(new URL(req.url!.replace(/^\/opencode\//, "/"), relay.url), {
    method: req.method, headers: req.headers,
  }, (response) => {
    res.writeHead(response.statusCode!, response.headers)
    response.pipe(res)
  })
  forward.on("error", () => res.destroy())
  res.on("close", () => forward.destroy())
  req.pipe(forward)
})
proxy.on("upgrade", (req, client, head) => {
  if (req.url !== "/opencode/hub/connect") return client.destroy()
  const socket = net.connect(relay.port!, "127.0.0.1", () => {
    socket.write("GET /hub/connect HTTP/1.1\r\n")
    for (let i = 0; i < req.rawHeaders.length; i += 2) socket.write(`${req.rawHeaders[i]}: ${req.rawHeaders[i+1]}\r\n`)
    socket.write("\r\n")
    socket.write(head)
    socket.pipe(client).pipe(socket)
  })
  client.on("error", () => socket.destroy())
  socket.on("error", () => client.destroy())
})
await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve))
const address = proxy.address()
if (!address || typeof address === "string") throw Error("No listener")
const entry = new URL(`http://127.0.0.1:${address.port}/opencode/`)
const relay = hub({ db, base: entry, port: 0 })
const open = () => connect({
  entry: relay.url.href, accessCode: key!, server: registration!.url, password: registration!.password,
  onStatus: online => console.log(online ? "Office online" : "Office offline"),
})
let device = visitorsOnly ? undefined : open()
await writeFile(path.join(root, "entry"), entry.href)
const inviter = key ? db.identify(key)! : self
const invite = () => writeFile(path.join(root, "link"), `${entry.origin}/blackbean/#pair=${db.invite(inviter)}`)
await invite()
console.log(`Relay ready ${entry.href}${visitorsOnly ? " (visitors only)" : ""}`)
watch(root, async (_, name) => {
  if (name !== "command") return
  const command = (await readFile(path.join(root, "command"), "utf8")).trim()
  if (command === "offline") device?.disconnect()
  if (command === "online" && device && !device.online()) { device.disconnect(); device = open() }
  if (command === "invite") await invite()
  if (command === "verify") console.log("Phone retained:", db.allowed(phone, self), "remaining visitors:", db.visitors(self).length)
  if (command === "stop") { device?.disconnect(); proxy.close(); await relay.stop(true); db.close(); process.exit() }
})
