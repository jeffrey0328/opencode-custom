import { gui } from "@opencode/plugin/gui/vite"

// No `defineConfig` import: this package does not install vite itself, so `vite` would not resolve from here.
export default { plugins: [gui()] }
