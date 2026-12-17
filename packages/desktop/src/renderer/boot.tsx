import "./styles.css"
import { render } from "solid-js/web"
import { api } from "./api"
import { DesktopApp } from "./desktop-app"
import { startDesktopMenu } from "./platform/menu"
import { startOperationLog } from "./oplog"
import { desktopVersion, initializeSentry } from "./startup/sentry"
import type { StartupDriver } from "./startup/splash"

export function boot(root: HTMLElement, onStartup: (startup: StartupDriver) => void) {
  const version = desktopVersion()
  startDesktopMenu(api)
  startOperationLog()
  render(() => <DesktopApp api={api} version={version} onStartup={onStartup} />, root)
  void initializeSentry(version)
}
