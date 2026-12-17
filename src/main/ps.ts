import { execFile } from 'child_process'
import { appendLog } from './log'
import { appError } from '../shared/envelope'

/** Run a read-only PowerShell script file and parse its JSON output. */
export function runPowerShellJson<T>(scriptPath: string, args: string[] = []): Promise<T> {
  const argv = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...args]
  appendLog('ps', `powershell ${argv.join(' ')}`)
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', argv, { windowsHide: true, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (stderr.trim()) appendLog('ps', stderr.trim())
      if (err) return reject(appError(`PowerShell failed: ${stderr.trim() || err.message}`))
      try {
        resolve(JSON.parse(stdout.replace(/^\uFEFF/, '')) as T)
      } catch {
        reject(appError('PowerShell returned something that is not JSON.'))
      }
    })
  })
}
