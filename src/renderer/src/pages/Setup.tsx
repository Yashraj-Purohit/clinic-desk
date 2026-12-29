import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Center, Code, Group, Paper, PasswordInput, Stack, Stepper, Text, TextInput, Title } from '@mantine/core'
import { IconAlertTriangle, IconPrinter } from '@tabler/icons-react'
import type { SessionUser, SetupStatus } from '@shared/auth'
import { call, errorMessage } from '../api'
import { PAGE_BG } from '../theme'
import { RestorePanel } from '../components/RestorePanel'

interface Props {
  status: SetupStatus
  onAccountCreated(user: SessionUser): void
  onDone(status: SetupStatus): void
}

/** First run: the clinic's name and an administrator, then the recovery key on paper. */
export function Setup({ status, onAccountCreated, onDone }: Props) {
  const [step, setStep] = useState(status.needsAccount ? 0 : 1)

  return (
    <Center mih="100vh" bg={PAGE_BG} p="xl" className="no-print-bg">
      <Paper withBorder shadow="sm" p={40} w={640} radius="lg" className="setup-card">
        <Stack gap="lg">
          <div className="no-print">
            <Title order={2} c="leaf.8">
              Welcome to Clinic Desk
            </Title>
            <Text c="dimmed">Two steps to set up this computer. You only do this once.</Text>
          </div>
          <Stepper active={step} size="sm" className="no-print">
            <Stepper.Step label="Clinic and administrator" />
            <Stepper.Step label="Recovery key" />
          </Stepper>
          {step === 0 ? (
            <AccountStep
              onCreated={(user) => {
                onAccountCreated(user)
                setStep(1)
              }}
            />
          ) : (
            <RecoveryKeyStep onDone={onDone} />
          )}
        </Stack>
      </Paper>
    </Center>
  )
}

/** The clinic's data is damaged, or Windows lost its key. The data file is not touched until a restore has worked. */
export function CannotOpen({ problem }: { problem: string }) {
  return (
    <Center mih="100vh" bg={PAGE_BG} p="xl">
      <Paper withBorder shadow="sm" p={40} w={640} radius="lg">
        <Stack gap="lg">
          <Title order={2}>Clinic Desk can’t open the clinic’s data</Title>
          <Text>
            Nothing has been deleted. First close Clinic Desk, restart the PC and try again. If you still see this, call your support contact, or
            restore the latest backup below.
          </Text>
          <Text size="sm" c="dimmed">
            Reason: {problem}
          </Text>
          <RestorePanel hasData={false} />
        </Stack>
      </Paper>
    </Center>
  )
}

function AccountStep({ onCreated }: { onCreated(user: SessionUser): void }) {
  const [form, setForm] = useState({ clinicName: '', fullName: '', username: '', password: '', repeat: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const set = (key: keyof typeof form) => (e: { currentTarget: { value: string } }) => setForm({ ...form, [key]: e.currentTarget.value })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (form.password !== form.repeat) {
      setError('The two passwords are different')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { repeat: _repeat, ...input } = form
      onCreated(await call('auth:createFirstAdmin', input))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (restoring) {
    return (
      <Stack>
        <Title order={4}>Restore a backup</Title>
        <Text size="sm">Use this to move the clinic to a new PC. You need the backup, normally on the USB drive, and the printed recovery key.</Text>
        <RestorePanel hasData={false} />
        <Group>
          <Button variant="subtle" onClick={() => setRestoring(false)}>
            Set up a new clinic instead
          </Button>
        </Group>
      </Stack>
    )
  }

  return (
    <form onSubmit={submit}>
      <Stack gap="md">
        <TextInput label="Clinic name" description="As it should appear on bills" value={form.clinicName} onChange={set('clinicName')} required autoFocus />
        <TextInput label="Your name" value={form.fullName} onChange={set('fullName')} required />
        <TextInput label="User name" description="For signing in, e.g. “admin”" value={form.username} onChange={set('username')} required />
        <PasswordInput label="Password" description="At least 8 characters, not only numbers" value={form.password} onChange={set('password')} required />
        <PasswordInput label="Password again" value={form.repeat} onChange={set('repeat')} required />
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="space-between">
          <Button variant="subtle" onClick={() => setRestoring(true)}>
            Moving from another PC? Restore a backup
          </Button>
          <Button type="submit" loading={busy}>
            Next
          </Button>
        </Group>
      </Stack>
    </form>
  )
}

function RecoveryKeyStep({ onDone }: { onDone(status: SetupStatus): void }) {
  const [key, setKey] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    call('auth:recoveryKey').then(setKey, (e) => setError(errorMessage(e)))
  }, [])

  async function confirm(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onDone(await call('auth:confirmRecoveryKey', typed))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={confirm}>
      <Stack gap="md">
        <Alert color="orange" icon={<IconAlertTriangle />} title="Keep this key on paper" className="no-print">
          The clinic’s data is locked with this key. If this computer breaks, the key is the only way to open the backups on a new one. Print
          it or write it down, and keep a copy outside the clinic.
        </Alert>
        <div className="print-area">
          <Text className="print-only" fw={700} size="xl">
            Clinic Desk recovery key
          </Text>
          <Code block fz={26} ta="center" py="lg" style={{ letterSpacing: 2, wordSpacing: 10, lineHeight: 1.6 }}>
            {key ? (
              <>
                {key.split('-').slice(0, 4).join(' ')}
                <br />
                {key.split('-').slice(4).join(' ')}
              </>
            ) : (
              '…'
            )}
          </Code>
          <Text className="print-only" mt="md">
            Keep this paper safe and private. Anyone with this key and a backup file can read the clinic’s patient records. Printed{' '}
            {new Date().toLocaleDateString('en-IN')}.
          </Text>
        </div>
        <Group className="no-print">
          <Button variant="light" leftSection={<IconPrinter size={18} />} onClick={() => window.print()}>
            Print
          </Button>
        </Group>
        <TextInput
          className="no-print"
          label="Type the key from your paper copy"
          description="This checks the copy is right. Spaces and capitals don’t matter."
          value={typed}
          onChange={(e) => setTyped(e.currentTarget.value)}
          styles={{ input: { fontFamily: 'monospace', fontSize: 18 } }}
          required
        />
        {error && (
          <Alert color="red" className="no-print">
            {error}
          </Alert>
        )}
        <Group justify="flex-end" className="no-print">
          <Button type="submit" loading={busy} disabled={!key}>
            Finish setup
          </Button>
        </Group>
      </Stack>
    </form>
  )
}
