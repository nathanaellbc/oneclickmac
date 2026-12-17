import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { createWindow } from './window'
import { busyJob, registerIpc } from './api'
import { closeWarning } from './jobs'

if (!app.requestSingleInstanceLock()) app.quit()

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.nathanaellbc.oneclickmac')
  app.on('browser-window-created', (_, w) => optimizer.watchWindowShortcuts(w))
  const dev = is.dev && process.env['ELECTRON_RENDERER_URL'] ? process.env['ELECTRON_RENDERER_URL'] : null
  const appUrl = dev ?? pathToFileURL(join(__dirname, '../renderer/index.html')).href
  registerIpc(appUrl)
  const win = createWindow(join(__dirname, '../preload/index.js'), appUrl, (w) => {
    if (is.dev && process.env['ELECTRON_RENDERER_URL']) void w.loadURL(process.env['ELECTRON_RENDERER_URL'])
    else void w.loadFile(join(__dirname, '../renderer/index.html'))
  }, () => closeWarning(busyJob()))
  app.on('second-instance', () => { if (win.isMinimized()) win.restore(); win.focus() })
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) app.relaunch() })
})

app.on('window-all-closed', () => app.quit())
