import path from "node:path"
import { stop } from "../../packages/client/src/promise/service"

const root = process.argv[2]
if (!root || !path.isAbsolute(root)) throw new Error("Expected isolated test root")
await stop({ file: path.join(root, "desktop", "opencode", "service-local.json") })
console.log("Stopped only the isolated registered backend.")
