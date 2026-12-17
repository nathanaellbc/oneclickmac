import { readFileSync, renameSync, writeFileSync } from 'fs'
import * as plist from 'plist'

const NVRAM_APPLE = '7C436110-AB2A-4BBB-A880-FE41995C9F82'

/**
 * Verbose boot (-v in boot-args) and the OpenCore menu wait (Misc.Boot.Timeout), written into a stick's config.plist
 * after 1401 has written and checked it. Everything else in the file stays as it was; when nothing differs the file is
 * not touched at all. Returns whether it changed.
 */
export function applyEfiSettings(configPath: string, s: { verbose: boolean; pickerTimeout: number }): boolean {
  const c = plist.parse(readFileSync(configPath, 'utf8')) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  const nv = (((c.NVRAM ??= {}).Add ??= {})[NVRAM_APPLE] ??= {}) as Record<string, unknown>
  const args = String(nv['boot-args'] ?? '').split(/\s+/).filter(Boolean)
  const hasV = args.includes('-v')
  const boot = ((c.Misc ??= {}).Boot ??= {}) as Record<string, unknown>
  if (hasV === s.verbose && boot.Timeout === s.pickerTimeout) return false
  nv['boot-args'] = (s.verbose ? (hasV ? args : [...args, '-v']) : args.filter((a) => a !== '-v')).join(' ')
  boot.Timeout = s.pickerTimeout
  writeFileSync(`${configPath}.tmp`, plist.build(c))
  renameSync(`${configPath}.tmp`, configPath)
  return true
}
