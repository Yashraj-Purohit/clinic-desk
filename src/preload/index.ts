import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type ClinicApi } from '@shared/ipc'

const api: ClinicApi = {
  system: {
    status: () => ipcRenderer.invoke(IPC.systemStatus)
  }
}

contextBridge.exposeInMainWorld('clinic', api)
