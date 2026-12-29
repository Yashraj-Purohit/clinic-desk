import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Group, Loader, Modal, Stack, Table, Text, TextInput } from '@mantine/core'
import { IconAlertTriangle, IconFolderOpen } from '@tabler/icons-react'
import type { BackupFile } from '@shared/backups'
import { call, ClinicError, errorMessage } from '../api'
import { formatDateTime } from '../format'

const SHOWN = 8

/** The backups that can be put back, and the steps to do it. `refresh` changes when there may be new ones. */
export function RestorePanel({ hasData, refresh }: { hasData: boolean; refresh?: string | null }) {
  const [files, setFiles] = useState<BackupFile[] | null>(null)
  const [all, setAll] = useState(false)
  const [chosen, setChosen] = useState<BackupFile | null>(null)
  const [key, setKey] = useState('')
  const [needsKey, setNeedsKey] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    call('backups:list').then(setFiles, (e) => setError(errorMessage(e)))
  }, [refresh])

  function choose(file: BackupFile) {
    setChosen(file)
    setKey('')
    setNeedsKey(file.id === 'current')
    setError(null)
  }

  async function pick() {
    setError(null)
    try {
      const file = await call('backups:pick')
      if (file) choose(file)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function restore(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await call('backups:restore', chosen!.id, key || null)
      setDone(true)
    } catch (err) {
      if (err instanceof ClinicError && (err.details as { needsKey?: boolean } | undefined)?.needsKey) setNeedsKey(true)
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Stack>
      {error && !chosen && <Alert color="red">{error}</Alert>}
      {!files && !error && <Loader />}
      {files?.length === 0 && <Text c="dimmed">No backups on this PC. If you have one on a USB drive, plug it in and choose the file.</Text>}
      {files && files.length > 0 && (
        <Table verticalSpacing="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Taken</Table.Th>
              <Table.Th>Kept on</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {(all ? files : files.slice(0, SHOWN)).map((f) => (
              <Table.Tr key={f.id}>
                <Table.Td fw={600}>{f.takenAt ? formatDateTime(f.takenAt) : 'Latest'}</Table.Td>
                <Table.Td>{f.label}</Table.Td>
                <Table.Td ta="right">
                  <Button variant="default" size="xs" onClick={() => choose(f)}>
                    Restore
                  </Button>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <Group>
        <Button variant="default" leftSection={<IconFolderOpen size={18} />} onClick={() => void pick()}>
          Choose a backup file
        </Button>
        {!all && files && files.length > SHOWN && (
          <Button variant="subtle" onClick={() => setAll(true)}>
            Show all {files.length}
          </Button>
        )}
      </Group>

      <Modal
        opened={chosen !== null}
        onClose={() => !busy && !done && setChosen(null)}
        withCloseButton={!busy && !done}
        title={<Text fw={700}>Restore this backup?</Text>}
      >
        {chosen &&
          (done ? (
            <Alert color="leaf" title="Restored">
              Clinic Desk is closing and will open again by itself. Then sign in as usual.
            </Alert>
          ) : (
            <form onSubmit={(e) => void restore(e)}>
              <Stack>
                <Text fw={600}>{chosen.takenAt ? formatDateTime(chosen.takenAt) : chosen.label}</Text>
                {hasData && (
                  <Alert color="orange" icon={<IconAlertTriangle />}>
                    Everything goes back to how it was then. Patients, visits and bills entered since will be gone from the app. Today’s data is
                    backed up first, so this can be undone.
                  </Alert>
                )}
                <Text size="sm">Staff sign in with the passwords they had at that time.</Text>
                {needsKey && (
                  <TextInput
                    label="Recovery key"
                    description="From the clinic’s printed copy. Spaces and capitals don’t matter."
                    value={key}
                    onChange={(e) => setKey(e.currentTarget.value)}
                    styles={{ input: { fontFamily: 'monospace' } }}
                    required
                    data-autofocus
                  />
                )}
                {error && <Alert color="red">{error}</Alert>}
                <Group justify="flex-end">
                  <Button variant="default" onClick={() => setChosen(null)} disabled={busy}>
                    Go back
                  </Button>
                  <Button type="submit" color="red" loading={busy}>
                    Restore this backup
                  </Button>
                </Group>
              </Stack>
            </form>
          ))}
      </Modal>
    </Stack>
  )
}
