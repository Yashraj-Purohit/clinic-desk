export interface BackupStatus {
  /** Newest backup on this PC. */
  lastAt: string | null
  /** The second place, normally a USB drive. */
  folder: string | null
  folderConnected: boolean
  folderLastAt: string | null
  /** The second place is on the same disk as the app's data, so it would be lost with it. */
  sameDisk: boolean
  /** Shown to whoever is at the desk until it is put right. */
  warning: string | null
}

export interface BackupFile {
  id: string
  /** Null for a file or data whose time isn't known from its name. */
  takenAt: string | null
  label: string
}
