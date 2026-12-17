import { execFile } from 'child_process'
import { appError } from '../shared/envelope'

let cached: boolean | null = null

/** `net session` only works for an administrator. Asked once per run. */
export function isAdmin(): Promise<boolean> {
  if (cached !== null) return Promise.resolve(cached)
  return new Promise((resolve) => execFile('net', ['session'], { windowsHide: true }, (e) => resolve((cached = !e))))
}

export const NOT_ADMIN = 'oneclickmac needs to run as administrator for this step. Close it, right-click it and pick “Run as administrator”. Nothing was changed.'

export async function requireAdmin(check: () => Promise<boolean> = isAdmin): Promise<void> {
  if (!(await check())) throw appError(NOT_ADMIN)
}
