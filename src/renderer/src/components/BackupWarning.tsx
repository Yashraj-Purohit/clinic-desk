import { useEffect, useState } from 'react'
import { Alert, Button, Group, Text } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import { useLocation } from 'react-router-dom'
import type { BackupStatus } from '@shared/backups'
import { call } from '../api'

/** Tells whoever is at the desk when backups need attention. Looks again on every page, not on a timer: that would keep the desk from locking. */
export function BackupWarning() {
  const { pathname } = useLocation()
  const [status, setStatus] = useState<BackupStatus | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    call('backups:status').then(setStatus, () => undefined)
  }, [pathname])

  if (!status?.warning || pathname === '/backups') return null

  async function retry() {
    setBusy(true)
    await call('backups:run').then(setStatus, () => undefined)
    setBusy(false)
  }

  return (
    <Alert color="orange" icon={<IconAlertTriangle />} mb="lg" className="no-print">
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm">{status.warning}</Text>
        {status.folder && (
          <Button size="xs" variant="default" loading={busy} onClick={() => void retry()} style={{ flexShrink: 0 }}>
            Back up now
          </Button>
        )}
      </Group>
    </Alert>
  )
}
