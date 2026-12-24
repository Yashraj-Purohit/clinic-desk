import { useState, type FormEvent } from 'react'
import { Alert, Button, Center, Paper, PasswordInput, Stack, Text, TextInput } from '@mantine/core'
import { IconInfoCircle } from '@tabler/icons-react'
import logo from '../assets/logo.png'
import { LIME } from '../theme'
import type { SessionUser } from '@shared/auth'
import { call, errorMessage } from '../api'

export function Login({ notice, onSignedIn }: { notice: string | null; onSignedIn(user: SessionUser): void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onSignedIn(await call('auth:login', username, password))
    } catch (e) {
      setError(errorMessage(e))
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Center h="100vh" bg={LIME}>
      <Paper withBorder shadow="md" p={40} w={420} radius="lg">
        <form onSubmit={submit}>
          <Stack gap="md">
            <img src={logo} alt="Nirmala’s Skin & Heart Clinic" style={{ width: '100%' }} />
            <Text c="dimmed" ta="center">
              Sign in to continue
            </Text>
            {notice && (
              <Alert color="blue" icon={<IconInfoCircle />}>
                {notice}
              </Alert>
            )}
            <TextInput label="User name" value={username} onChange={(e) => setUsername(e.currentTarget.value)} autoFocus autoComplete="username" required />
            <PasswordInput label="Password" value={password} onChange={(e) => setPassword(e.currentTarget.value)} autoComplete="current-password" required />
            {error && <Alert color="red">{error}</Alert>}
            <Button type="submit" loading={busy} fullWidth>
              Sign in
            </Button>
            <Text size="sm" c="dimmed">
              Forgot your password? Ask the clinic administrator to reset it.
            </Text>
          </Stack>
        </form>
      </Paper>
    </Center>
  )
}
