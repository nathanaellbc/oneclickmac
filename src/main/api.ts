import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join } from 'path'
import { API_METHODS, type JobKind } from '../shared/types'
import { appError, wrap } from '../shared/envelope'
import { execFile } from 'child_process'
import { engineConfig, usbList } from './engine'
import { readDisks } from './disks'
import { httpGet } from './catalog'
import { dataDir, appendLog } from './log'
import { makeService, type Service } from './service'
import { isAppUrl } from './window'
import { Jobs } from './jobs'
import { isAdmin } from './admin'
import { runPowerShellScript } from './pswrite'
import { httpAll, httpRange } from './download'
import { statfsSync } from 'fs'
import { tarExtract } from './import1401'

/** Packaged: next to the app. Dev: the repo's resources folder. */
const resources = (): string => (app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'))

/** Every ipcMain.handle lives here; the work itself is in service.ts. */
let busy: () => JobKind | null = () => null
/** The kind of change running now, for the window's close guard. */
export const busyJob = (): JobKind | null => busy()

export function registerIpc(appUrl: string): void {
  let jobsRef: Jobs | null = null
  busy = () => jobsRef?.busy() ?? null
  const svc: Service = makeService({
    engine: engineConfig(resources()),
    data: dataDir,
    readDisks: () => readDisks(join(resources(), 'scripts')),
    fetch: httpGet,
    pickFolder: async () => {
      const win = BrowserWindow.getFocusedWindow()
      const opts = { title: 'Pick a folder with a working EFI', properties: ['openDirectory' as const] }
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      return r.canceled ? null : (r.filePaths[0] ?? null)
    },
    open: async (p) => { const err = await shell.openPath(p); if (err) throw new Error(err) },
    driveRoot: (l) => `${l}:\\`,
    jobs: (jobsRef = new Jobs((e) => { for (const w of BrowserWindow.getAllWindows()) if (isAppUrl(w.webContents.getURL(), appUrl)) w.webContents.send('ocm:job', e) })),
    isAdmin,
    ps: runPowerShellScript,
    getRange: httpRange,
    getAll: httpAll,
    freeBytes: (p) => { const s = statfsSync(p); return s.bavail * s.bsize },
    resource: (n) => join(resources(), 'scripts', n),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    usbList: () => usbList(engineConfig(resources())),
    shutdown: (args) => new Promise((ok, no) => execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'shutdown.exe'), args, { windowsHide: true }, (e, _o, err) => (e ? no(appError(`Windows refused to restart: ${String(err || e.message).trim()}`)) : ok()))),
    vendor: join(resources(), 'vendor'),
    extract: tarExtract,
    openUrl: async (u) => { if (!/^https:\/\//.test(u)) throw appError('Only https pages open from oneclickmac.'); await shell.openExternal(u) },
    pickZip: async () => {
      const win = BrowserWindow.getFocusedWindow()
      const opts = { title: 'Pick 1401-Windows zip', properties: ['openFile' as const], filters: [{ name: '1401 for Windows', extensions: ['zip'] }] }
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      return r.canceled ? null : (r.filePaths[0] ?? null)
    },
    pickFile: async () => {
      const win = BrowserWindow.getFocusedWindow()
      const opts = { title: 'Pick InstallAssistant.pkg', properties: ['openFile' as const], filters: [{ name: 'macOS installer', extensions: ['pkg'] }] }
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      return r.canceled ? null : (r.filePaths[0] ?? null)
    }
  })
  for (const m of API_METHODS) {
    ipcMain.handle(`ocm:${m}`, (e, ...args: unknown[]) => wrap(async () => {
      if (!isAppUrl(e.senderFrame?.url ?? '', appUrl)) throw new Error('Refused: only oneclickmac’s own page may call this.')
      const r = await (svc[m] as (...a: unknown[]) => Promise<unknown>)(...args)
      return r
    }).then((env) => { if (!env.ok) appendLog('api', `${m} failed: ${env.error.reason}`); return env }))
  }
}
