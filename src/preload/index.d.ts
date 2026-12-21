import type { ClinicApi } from '@shared/ipc'

declare global {
  interface Window {
    clinic: ClinicApi
  }
}
