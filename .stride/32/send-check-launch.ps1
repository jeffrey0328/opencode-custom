param([Parameter(Mandatory=$true)][string]$Root, [Parameter(Mandatory=$true)][string]$BunExe)
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$Root = [System.IO.Path]::GetFullPath($Root)
if (Test-Path $Root) { throw "Use a new, nonexistent test root: $Root" }
foreach ($port in @(6468, 6469, 6470)) {
  $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
  try { $listener.Start() } finally { $listener.Stop() }
}
New-Item -ItemType Directory -Path $Root, "$Root/roaming", "$Root/local", "$Root/project", "$Root/desktop", "$Root/resources" -Force | Out-Null
Copy-Item (Join-Path $repo "packages/desktop/resources/icons") "$Root/resources/icons" -Recurse
Set-Content -Encoding utf8 "$Root/desktop/opencode.settings" '{"firstLaunchOnboardingComplete":true}'
Set-Content -Encoding utf8 "$Root/project/example.txt" "Isolated test project."
$config = @{
  model = "local-test/local-test"
  policies = @(@{action="provider.use";resource="*";effect="deny"}, @{action="provider.use";resource="local-test";effect="allow"})
  providers = @{"local-test" = @{name="Local test";package="aisdk:@ai-sdk/openai-compatible";settings=@{baseURL="http://127.0.0.1:6469/v1";apiKey=[guid]::NewGuid().ToString()};models=@{"local-test"=@{name="Local test"}}}}
}
$config | ConvertTo-Json -Depth 20 | Set-Content -Encoding utf8 "$Root/project/opencode.json"
Get-ChildItem Env: | Where-Object { $_.Name -match '^(OPENCODE_|ELECTRON_|XDG_)|TOKEN|PASSWORD|SECRET|API_KEY|PROXY' } | ForEach-Object { Remove-Item "Env:$($_.Name)" }
$env:HOME = $Root
$env:USERPROFILE = $Root
$env:APPDATA = "$Root/roaming"
$env:LOCALAPPDATA = "$Root/local"
$env:TEMP = $Root
$env:TMP = $Root
$env:XDG_DATA_HOME = "$Root/data"
$env:XDG_CONFIG_HOME = "$Root/config"
$env:XDG_CACHE_HOME = "$Root/cache"
$env:XDG_STATE_HOME = "$Root/state"
$env:OPENCODE_DESKTOP_TEST_ROOT = $Root
$env:OPENCODE_DESKTOP_ISOLATED_SERVER = "1"
$env:OPENCODE_DESKTOP_SERVER_CHANNEL = "local"
$env:OPENCODE_DESKTOP_CLI_DEV = Join-Path $repo "packages/cli"
$env:OPENCODE_DESKTOP_REMOTE_DEBUGGING_PORT = "6468"
$env:OPENCODE_CHANNEL = "local"
$env:OPENCODE_VERSION = "2.4.9-local-sendcheck"
$env:OPENCODE_DISABLE_CHANNEL_DB = "0"
$env:OPENCODE_DISABLE_MODELS_FETCH = "1"
$env:OPENCODE_DISABLE_AUTOUPDATE = "1"
$env:OPENCODE_MODELS_URL = "http://127.0.0.1:6469"
$env:ELECTRON_ENTRY = "$Root/out/main/index.js"
$env:PATH = "$(Split-Path $BunExe);$env:PATH"
Set-Location (Join-Path $repo "packages/desktop")
& $BunExe (Join-Path $PSScriptRoot "send-check-run.ts") $Root
