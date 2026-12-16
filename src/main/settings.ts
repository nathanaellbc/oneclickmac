import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import type { Settings } from '../shared/types'

export const DEFAULT_SETTINGS: Settings = { verbose: false, pickerTimeout: 20, keepInstaller: true, removeInstall: true, theme: 'light', backupSources: [] }

export function loadSettings(file: string): Settings {
  try {
    const s = JSON.parse(readFileSync(file, 'utf8')) as Partial<Settings>
    return {
      verbose: typeof s.verbose === 'boolean' ? s.verbose : DEFAULT_SETTINGS.verbose,
      pickerTimeout: Number.isInteger(s.pickerTimeout) && s.pickerTimeout! >= 0 && s.pickerTimeout! <= 60 ? s.pickerTimeout! : DEFAULT_SETTINGS.pickerTimeout,
      keepInstaller: typeof s.keepInstaller === 'boolean' ? s.keepInstaller : DEFAULT_SETTINGS.keepInstaller,
      removeInstall: typeof s.removeInstall === 'boolean' ? s.removeInstall : DEFAULT_SETTINGS.removeInstall,
      theme: s.theme === 'dark' ? 'dark' : 'light',
      backupSources: Array.isArray(s.backupSources) ? s.backupSources.filter((x): x is string => typeof x === 'string') : []
    }
  } catch {
    return { ...DEFAULT_SETTINGS, backupSources: [] }
  }
}

/** Writes beside the file, then swaps, so a crash never leaves half a settings file. */
export function saveSettings(file: string, s: Settings): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(s, null, 2))
  renameSync(`${file}.tmp`, file)
}
