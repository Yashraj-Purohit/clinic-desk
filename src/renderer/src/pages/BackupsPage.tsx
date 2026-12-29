import { useEffect, useState } from 'react'
import { Alert, Button, Card, Loader, SimpleGrid, Stack, Text, Title } from '@mantine/core'
import { IconAlertTriangle, IconDatabaseExport, IconUsb } from '@tabler/icons-react'
import type { BackupStatus } from '@shared/backups'
import { call, errorMessage } from '../api'
import { PageHeader } from '../components/ui'
import { RestorePanel } from '../components/RestorePanel'
import { formatDateTime } from '../format'

export function BackupsPage() {
  const [status, setStatus] = useState<BackupStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'run' | 'folder' | null>(null)

  useEffect(() => {
    call('backups:status').then(setStatus, (e) => setError(errorMessage(e)))
  }, [])

  async function act(which: 'run' | 'folder') {
    setBusy(which)
    setError(null)
    try {
      setStatus(await call(which === 'run' ? 'backups:run' : 'backups:chooseFolder'))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  if (!status) return error ? <Alert color="red">{error}</Alert> : <Loader />
  return (
    <Stack gap="lg">
      <PageHeader
        crumbs={[{ label: 'Admin' }, { label: 'Backups' }]}
        title="Backups"
        subtitle="Taken by themselves every two hours of use, and when Clinic Desk closes"
        actions={
          <Button leftSection={<IconDatabaseExport size={18} />} loading={busy === 'run'} onClick={() => void act('run')}>
            Back up now
          </Button>
        }
      />
      {error && <Alert color="red">{error}</Alert>}
      {status.warning && (
        <Alert color="orange" icon={<IconAlertTriangle />}>
          {status.warning}
        </Alert>
      )}
      <SimpleGrid cols={2}>
        <Card>
          <Stack gap="xs">
            <Title order={4}>On this PC</Title>
            <Text>
              Last backup: <b>{status.lastAt ? formatDateTime(status.lastAt) : 'none yet'}</b>
            </Text>
            <Text size="sm" c="dimmed">
              Every backup of the last 3 days, then one a day for 60 days.
            </Text>
          </Stack>
        </Card>
        <Card>
          <Stack gap="xs" align="flex-start">
            <Title order={4}>Backup drive</Title>
            {status.folder ? (
              <>
                <Text>
                  Last copy: <b>{status.folderLastAt ? formatDateTime(status.folderLastAt) : 'none yet'}</b>
                </Text>
                <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
                  {status.folderConnected ? 'Connected' : 'Not plugged in'}: {status.folder}
                </Text>
                {status.sameDisk && (
                  <Text size="sm" c="orange.9">
                    This folder is on the same disk as the app, so both would be lost together. A USB drive is safer.
                  </Text>
                )}
              </>
            ) : (
              <Text>Not set up, so if this PC breaks, the backups are lost with it. Plug in a USB drive kept for backups, then choose it here.</Text>
            )}
            <Button variant="default" leftSection={<IconUsb size={18} />} loading={busy === 'folder'} onClick={() => void act('folder')}>
              {status.folder ? 'Choose another drive' : 'Choose the drive'}
            </Button>
          </Stack>
        </Card>
      </SimpleGrid>
      <Card>
        <Stack>
          <div>
            <Title order={4}>Restore a backup</Title>
            <Text size="sm" c="dimmed">
              Backups are locked with the clinic’s recovery key. On another PC, the printed key is needed to open one.
            </Text>
          </div>
          <RestorePanel hasData refresh={status.lastAt} />
        </Stack>
      </Card>
    </Stack>
  )
}
