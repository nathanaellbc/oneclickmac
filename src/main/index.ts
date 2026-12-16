import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { createWindow } from './window'
import { registerIpc } from './api'

if (!app.requestSingleInstanceLock()) app.quit()

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.nathanaellbc.oneclickmac')
  app.on('browser-window-created', (_, w) => optimizer.watchWindowShortcuts(w))
  registerIpc()
  const win = createWindow(join(__dirname, '../preload/index.js'), (w) => {
    if (is.dev && process.env['ELECTRON_RENDERER_URL']) void w.loadURL(process.env['ELECTRON_RENDERER_URL'])
    else void w.loadFile(join(__dirname, '../renderer/index.html'))
  })
  app.on('second-instance', () => { if (win.isMinimized()) win.restore(); win.focus() })
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) app.relaunch() })
})

app.on('window-all-closed', () => app.quit())
