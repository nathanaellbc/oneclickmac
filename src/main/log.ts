import { appendFileSync, mkdirSync } from 'fs'
import { join } from 'path'

export function dataDir(...parts: string[]): string {
  const base = process.env.LOCALAPPDATA ?? join(process.env.USERPROFILE ?? '.', 'AppData', 'Local')
  return join(base, 'oneclickmac', ...parts)
}

/** Every child-process line and every command run goes to %LOCALAPPDATA%\oneclickmac\logs\<YYYY-MM-DD>.log. */
export function appendLog(source: string, line: string): void {
  try {
    const dir = dataDir('logs')
    mkdirSync(dir, { recursive: true })
    const now = new Date()
    const day = now.toISOString().slice(0, 10)
    appendFileSync(join(dir, `${day}.log`), `${now.toISOString()} [${source}] ${line}\n`, 'utf8')
  } catch {
    // logging must never break the app
  }
}
