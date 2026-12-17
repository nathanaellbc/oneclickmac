import { spawn } from 'child_process'
import { appError } from '../shared/envelope'
import { appendLog } from './log'

/** PowerShell's -EncodedCommand: UTF-16LE, base64. No temporary script file, no quoting problems. */
export const encodeCommand = (script: string): string => Buffer.from(script, 'utf16le').toString('base64')

/** Stops at the first error and prints the script's own message on one line, so the window shows that and not PowerShell's noise. */
export function wrapScript(script: string): string {
  return `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
${script}
} catch {
  [Console]::Out.WriteLine('OCMERROR ' + (($_.Exception.Message -split "\\r?\\n") -join ' '))
  exit 1
}
`
}

/** Runs a script that changes something. Every line is logged and passed on; a failure rejects with the script's own reason. */
export function runPowerShellScript(script: string, onLine?: (l: string) => void, signal?: AbortSignal): Promise<string> {
  appendLog('ps-write', `script:\n${script}`)
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodeCommand(wrapScript(script))], { windowsHide: true })
    let out = '', err = '', buf = '', failure = ''
    const onAbort = (): void => { child.kill() }
    signal?.addEventListener('abort', onAbort)
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8')
    child.stdout.on('data', (c: string) => {
      out += c; buf += c
      const lines = buf.split(/\r?\n/)
      buf = lines.pop() ?? ''
      for (const l of lines) {
        appendLog('ps-write', l)
        if (l.startsWith('OCMERROR ')) failure = l.slice(9).trim()
        else onLine?.(l)
      }
    })
    child.stderr.on('data', (c: string) => { err += c })
    child.on('error', (e) => reject(appError(`PowerShell could not start: ${e.message}`)))
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort)
      if (buf) { appendLog('ps-write', buf); if (buf.startsWith('OCMERROR ')) failure = buf.slice(9).trim(); else onLine?.(buf) }
      if (err.trim()) appendLog('ps-write!', err.trim())
      if (signal?.aborted) return reject(appError('Stopped.'))
      if (code !== 0) return reject(appError(failure || err.trim().split(/\r?\n/)[0] || `PowerShell stopped with exit code ${code}.`))
      resolve(out.replace(/\r?\nOCMERROR.*$/s, '').trimEnd())
    })
  })
}
