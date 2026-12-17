import { execFile } from 'child_process'
import { join } from 'path'
import { appError } from '../shared/envelope'

let cached: boolean | null = null

/** High (S-1-16-12288) or System (S-1-16-16384) mandatory level in `whoami /groups`: the process runs elevated. */
export function elevatedFromGroups(text: string): boolean {
  return /S-1-16-(12288|16384)\b/.test(text)
}

/** Reads this process's own token through whoami, so it doesn't depend on any Windows service. Asked once per run. */
export function isAdmin(): Promise<boolean> {
  if (cached !== null) return Promise.resolve(cached)
  return new Promise((resolve) => execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe'), ['/groups'], { windowsHide: true }, (e, out) => resolve((cached = !e && elevatedFromGroups(String(out))))))
}

export const NOT_ADMIN = 'oneclickmac needs to run as administrator for this step. Close it, right-click it and pick “Run as administrator”. Nothing was changed.'

export async function requireAdmin(check: () => Promise<boolean> = isAdmin): Promise<void> {
  if (!(await check())) throw appError(NOT_ADMIN)
}
