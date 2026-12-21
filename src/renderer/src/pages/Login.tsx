import { useState, type FormEvent } from 'react'
import { Alert, Avatar, Button, Center, Group, Paper, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconInfoCircle, IconStethoscope } from '@tabler/icons-react'
import { PAGE_BG } from '../theme'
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
    <Center h="100vh" bg={PAGE_BG}>
      <Paper withBorder shadow="md" p={40} w={420} radius="lg">
        <form onSubmit={submit}>
          <Stack gap="md">
            <Group gap="sm">
              <Avatar color="emerald" variant="filled" radius="md" size={44}>
                <IconStethoscope size={26} />
              </Avatar>
              <div>
                <Title order={2} c="emerald.8" lh={1.1}>
                  Clinic Desk
                </Title>
                <Text c="dimmed" size="sm">
                  Sign in to continue
                </Text>
              </div>
            </Group>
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
