import { BrowserWindow, ipcMain, screen, shell, type BrowserWindowConstructorOptions } from 'electron'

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

/** Scale the content down when the screen's work area is smaller than the window; never up. */
export function fitZoom(workArea: { width: number; height: number }): number {
  return Math.min(1, workArea.width / WINDOW.width, workArea.height / WINDOW.height)
}

export function createWindow(preload: string, load: (w: BrowserWindow) => void): BrowserWindow {
  const zoom = fitZoom(screen.getPrimaryDisplay().workAreaSize)
  const o = windowOptions(preload)
  const win = new BrowserWindow({ ...o, width: Math.floor(WINDOW.width * zoom), height: Math.floor(WINDOW.height * zoom) })
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(zoom))
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  ipcMain.on('win:minimize', () => win.minimize())
  ipcMain.on('win:close', () => win.close())
  load(win)
  return win
}
