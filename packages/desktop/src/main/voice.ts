import { spawn } from "node:child_process"
import path from "node:path"

const script = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$info = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -eq 'zh-CN' } | Select-Object -First 1
if ($null -eq $info) { throw 'Chinese recognizer unavailable' }
$engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($info)
$stream = [System.IO.MemoryStream]::new()
try {
  [Console]::OpenStandardInput().CopyTo($stream)
  $stream.Position = 0
  $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
  $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
  $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(181)
  $engine.SetInputToAudioStream($stream, $format)
  $parts = [System.Collections.Generic.List[string]]::new()
  Register-ObjectEvent -InputObject $engine -EventName SpeechRecognized -SourceIdentifier voice-result | Out-Null
  Register-ObjectEvent -InputObject $engine -EventName RecognizeCompleted -SourceIdentifier voice-complete | Out-Null
  $engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
  while ($true) {
    $event = Wait-Event -Timeout 40
    if ($null -eq $event) { throw 'Recognition timed out' }
    if ($event.SourceIdentifier -eq 'voice-result') { $parts.Add($event.SourceEventArgs.Result.Text) }
    if ($event.SourceIdentifier -eq 'voice-complete') {
      if ($null -ne $event.SourceEventArgs.Error) { throw $event.SourceEventArgs.Error }
      Remove-Event -EventIdentifier $event.EventIdentifier
      break
    }
    Remove-Event -EventIdentifier $event.EventIdentifier
  }
  [Console]::Out.Write([string]::Join('', $parts))
} finally {
  $engine.Dispose()
  $stream.Dispose()
}
`

export function transcribeVoice(pcm: Uint8Array): Promise<string> {
  if (process.platform !== "win32") return Promise.reject(new Error("Voice recognition is unavailable"))

  if (pcm.byteLength > 181 * 16000 * 2 || pcm.byteLength % 2 !== 0)
    return Promise.reject(new Error("Invalid voice audio"))

  return new Promise((resolve, reject) => {
    const child = spawn(
      path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
    )

    const timer = setTimeout(() => child.kill(), 45_000)
    const output: Buffer[] = []
    child.stdout.on("data", (chunk: Buffer) => output.push(chunk))
    child.stderr.resume()
    child.stdin.on("error", () => {})
    child.on("error", (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on("close", (code) => {
      clearTimeout(timer)

      if (code !== 0) return reject(new Error("Voice recognition failed"))

      resolve(Buffer.concat(output).toString("utf8"))
    })
    child.stdin.end(pcm)
  })
}
