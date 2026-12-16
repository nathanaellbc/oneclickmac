import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS, type OcmApi } from '../shared/types'
import { unwrap } from '../shared/envelope'

const api = Object.fromEntries(
  API_METHODS.map((m) => [m, (...args: unknown[]) => unwrap(ipcRenderer.invoke(`ocm:${m}`, ...args))])
) as unknown as OcmApi
api.minimize = () => ipcRenderer.send('win:minimize')
api.close = () => ipcRenderer.send('win:close')

contextBridge.exposeInMainWorld('ocm', api)
