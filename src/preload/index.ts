import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS, type Channel, type ClinicBridge } from '@shared/ipc'

const allowed = new Set<string>(CHANNELS)

const bridge: ClinicBridge = {
  invoke(channel: Channel, ...args: unknown[]) {
    if (!allowed.has(channel)) return Promise.resolve({ ok: false, code: 'FORBIDDEN', message: 'Unknown request' })
    return ipcRenderer.invoke(channel, ...args)
  }
}

contextBridge.exposeInMainWorld('clinic', bridge)
