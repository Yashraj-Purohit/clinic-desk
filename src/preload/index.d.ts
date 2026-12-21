import type { ClinicBridge } from '@shared/ipc'

declare global {
  interface Window {
    /** Missing when the screens are opened in a plain web browser. */
    clinic?: ClinicBridge
  }
}
