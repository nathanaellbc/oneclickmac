import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import type { Settings } from '../shared/types'

export const DEFAULT_SETTINGS: Settings = { verbose: false, pickerTimeout: 20, keepInstaller: true, removeInstall: true, theme: 'light', backupSources: [] }

/** Every field checked on its own; anything odd falls back to its default. Used for files and for what the window sends. */
export function cleanSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>
  return {
      verbose: typeof s.verbose === 'boolean' ? s.verbose : DEFAULT_SETTINGS.verbose,
      pickerTimeout: Number.isInteger(s.pickerTimeout) && s.pickerTimeout! >= 0 && s.pickerTimeout! <= 60 ? s.pickerTimeout! : DEFAULT_SETTINGS.pickerTimeout,
      keepInstaller: typeof s.keepInstaller === 'boolean' ? s.keepInstaller : DEFAULT_SETTINGS.keepInstaller,
      removeInstall: typeof s.removeInstall === 'boolean' ? s.removeInstall : DEFAULT_SETTINGS.removeInstall,
      theme: s.theme === 'dark' ? 'dark' : 'light',
      backupSources: Array.isArray(s.backupSources) ? s.backupSources.filter((x): x is string => typeof x === 'string') : []
  }
}

export function loadSettings(file: string): Settings {
  try {
    return cleanSettings(JSON.parse(readFileSync(file, 'utf8')))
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
