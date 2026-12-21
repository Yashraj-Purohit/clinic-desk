import { useState, type FormEvent } from 'react'
import { Alert, Button, Group, PasswordInput, Stack } from '@mantine/core'
import { call, errorMessage } from '../api'

export function ChangePassword({ onDone }: { onDone(): void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (next !== repeat) {
      setError('The two new passwords are different')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await call('auth:changePassword', current, next)
      onDone()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <Stack gap="md">
        <PasswordInput label="Current password" value={current} onChange={(e) => setCurrent(e.currentTarget.value)} required autoFocus />
        <PasswordInput label="New password" description="At least 8 characters, not only numbers" value={next} onChange={(e) => setNext(e.currentTarget.value)} required />
        <PasswordInput label="New password again" value={repeat} onChange={(e) => setRepeat(e.currentTarget.value)} required />
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button type="submit" loading={busy}>
            Change password
          </Button>
        </Group>
      </Stack>
    </form>
  )
}
