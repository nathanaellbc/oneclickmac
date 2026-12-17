import { BrowserWindow, dialog, ipcMain, screen, shell, type BrowserWindowConstructorOptions } from 'electron'

export const WINDOW = { width: 1400, height: 920 } as const

/** The window is only the app's own squircle card: no native title bar, frame or overlay of any kind. */
export function windowOptions(preload: string): BrowserWindowConstructorOptions {
  return {
    width: WINDOW.width,
    height: WINDOW.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    title: 'oneclickmac',
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true }
  }
}

/** True only for the app's own page (same file, any #hash) or, in development, the dev server's origin. */
export function isAppUrl(url: string, appUrl: string): boolean {
  try {
    const u = new URL(url), a = new URL(appUrl)
    if (a.protocol === 'file:') return u.protocol === 'file:' && decodeURIComponent(u.pathname).toLowerCase() === decodeURIComponent(a.pathname).toLowerCase()
    return u.origin === a.origin
  } catch { return false }
}

/** Scale the content down when the screen's work area is smaller than the window; never up. */
export function fitZoom(workArea: { width: number; height: number }): number {
  return Math.min(1, workArea.width / WINDOW.width, workArea.height / WINDOW.height)
}

export function createWindow(preload: string, appUrl: string, load: (w: BrowserWindow) => void, closeGuard: () => string | null = () => null): BrowserWindow {
  const zoom = fitZoom(screen.getPrimaryDisplay().workAreaSize)
  const o = windowOptions(preload)
  const win = new BrowserWindow({ ...o, width: Math.floor(WINDOW.width * zoom), height: Math.floor(WINDOW.height * zoom) })
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(zoom))
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // A link or file dropped on the window must never load in it: the preload (and so the API) would come along.
  const stay = (e: { preventDefault(): void }, url: string): void => { if (!isAppUrl(url, appUrl)) e.preventDefault() }
  win.webContents.on('will-navigate', stay)
  win.webContents.on('will-redirect', stay)
  const own = (e: Electron.IpcMainEvent): boolean => isAppUrl(e.senderFrame?.url ?? '', appUrl)
  ipcMain.on('win:minimize', (e) => { if (own(e)) win.minimize() })
  ipcMain.on('win:close', (e) => { if (own(e)) win.close() })
  // A disk or stick change must not be cut off halfway by closing the window (Alt+F4 or the title bar).
  win.on('close', (e) => {
    const why = closeGuard()
    if (!why) return
    e.preventDefault()
    void dialog.showMessageBox(win, { type: 'warning', message: why, buttons: ['OK'] })
  })
  load(win)
  return win
}
