import manifest from "../../../manifest.json" with { type: "json" }
import { phoneHub } from "./phone-hub"

export const blackBean = phoneHub || import.meta.env.VITE_OPENCODE_CHANNEL === "prod"

export const appName = blackBean ? manifest.name : "OpenCode"
