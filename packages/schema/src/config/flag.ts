export * as ConfigFlag from "./flag.js"

/** The `OPENCODE_FLAGS` entry that enables all flags except opt-in-only flags, as in `all,-media_blob`. */
export const wildcard = "all"

/**
 * Flags default to on in local and dev builds and off in releases, except for `optInOnly` flags, which must be
 * named explicitly in `experimental.<key>` or `OPENCODE_FLAGS`, and `onEverywhere` flags, which default to on in
 * every build. Read a flag with Core's `Flag.enabled("<key>")`.
 */
export const registry = {
  todo: "Give agents the todowrite tool, which keeps a todo list for multi-step work and shows it to the user as the plan.",
  media_blob: "Store new session media once in a deduplicated blob table instead of inline in every message row.",
  artifacts: "Enable experimental artifacts backed by pluggable providers.",
  console_watches:
    "Watch Slack threads, GitHub pull requests, issues, commits and Actions runs, and the workspace's MCP servers' events through OpenCode Console, and wake sessions when they change.",
  model_speeds:
    "Offer a model's faster and slower service tiers (fast, flex…) as speeds of that model: one entry in the model picker with a speed selector, instead of a separate entry per tier such as gpt-5.5-fast.",
  full_codemode: "Enable the full Code Mode work in progress.",
  codemode_agents:
    "Let Code Mode scripts start subagents with agent() and make single model calls with llm(), each optionally returning a value checked against a schema, so one script can fan work out, verify it and combine the results.",
  machines: "Let a tool path name a machine, as in gpu:/work/train.py, and act on that machine's files and processes.",
  home_memory:
    "Give sessions a shared global memory/, docs/ and scripts/ workspace the agent can use freely, tidied by a daily maintenance session that reads recent conversations across projects.",
  project_overlay:
    "Load a personal config dir for each project from ~/.blackbean/project/<project-id>/, read like an extra .blackbean dir that ranks above the repo's own.",
  opencode_api:
    'Let Code Mode scripts call the OpenCode HTTP API with fetch("opencode:///api/..."), in-process and already signed in, with calls checked as the equivalent opencode api shell command. On by default in local and dev builds and unavailable in releases.',
  mcp_skills:
    "Load skills from MCP servers that offer them (the io.modelcontextprotocol/skills extension), named <server>:<skill>.",
  compaction_jobs:
    "List a session's subagents, with their session IDs, and its running background jobs in its compaction checkpoints, so the agent can still continue or account for them after compacting.",
  sqlite_fts:
    "Build an SQLite full-text index of session titles and message text in the background, and enable the opencode.session.search and opencode.session.read tools. The index covers every session in the database and starts while any loaded location enables it; SQLite keeps it current from then on, also after this is turned off.",
  google_ai_plan:
    "Offer Sign in with Google (AI Ultra), which runs Gemini models on the user's Google AI plan instead of an API key.",
  browser_stream_tunnel:
    "Stream remote desktop browser TCP traffic over one prewarmed, ticket-authenticated binary WebSocket per live browser attachment instead of per-chunk RPC.",
  draft_side_region:
    "Give the new-conversation screen's side region the session's New tab view: launcher rows, the browser address bar and recent pages, and recently closed tabs, with browser and terminal working on drafts and open tabs carrying over when the first prompt promotes the draft.",
  session_watch:
    "Let a session watch another session with opencode.session.watch: when the watched session finishes a run (success, failure or interruption), the watcher gets one notice with the outcome and wakes. One-shot and durable across restarts.",
} as const satisfies Record<string, string>
export type Key = keyof typeof registry

/** Flags the server reports to clients at `GET /api/experimental/flag`, so they can adapt their UI. */
export const ui: readonly Key[] = ["full_codemode", "todo", "draft_side_region"]

/** No flag is opt-in only right now; the set stays so a new one can be added without touching the resolver. */
export const optInOnly: ReadonlySet<Key> = new Set<Key>([])

/** Flags that default to on in every build, releases included. `OPENCODE_FLAGS` and `experimental.<key>` still turn them off. */
export const onEverywhere: ReadonlySet<Key> = new Set(["todo", "draft_side_region", "session_watch"])

/** Flags that stay off outside local and dev builds, whatever `OPENCODE_FLAGS` or config say. */
export const localOnly: ReadonlySet<Key> = new Set(["opencode_api", "google_ai_plan"])
