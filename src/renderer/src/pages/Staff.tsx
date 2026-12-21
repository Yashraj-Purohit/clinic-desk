import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Alert, Avatar, Badge, Button, Card, Group, Modal, PasswordInput, SegmentedControl, Stack, Switch, Table, Text, TextInput } from '@mantine/core'
import { IconUserPlus } from '@tabler/icons-react'
import type { Role, StaffMember } from '@shared/auth'
import { call, errorMessage } from '../api'
import { formatDateTime } from '../format'
import { useAuth } from '../auth'
import { initials, PageHeader } from '../components/ui'

const ROLE_LABEL: Record<Role, string> = { admin: 'Administrator', reception: 'Reception' }

export function Staff() {
  const { user } = useAuth()
  const [staff, setStaff] = useState<StaffMember[]>([])
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<StaffMember | 'new' | null>(null)
  const [resetting, setResetting] = useState<StaffMember | null>(null)

  const load = useCallback(() => {
    call('staff:list').then(setStaff, (e) => setError(errorMessage(e)))
  }, [])
  useEffect(load, [load])

  return (
    <Stack gap="lg">
      <PageHeader
        crumbs={[{ label: 'Admin' }, { label: 'Staff' }]}
        title="Staff"
        subtitle="Who can sign in. Reception can’t change prices, services, staff or settings."
        actions={
          <Button leftSection={<IconUserPlus size={18} />} onClick={() => setEditing('new')}>
            Add staff
          </Button>
        }
      />
      {error && <Alert color="red">{error}</Alert>}
      <Card padding={0}>
      <Table fz="md" highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>User name</Table.Th>
            <Table.Th>Role</Table.Th>
            <Table.Th>Last sign-in</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {staff.map((s) => (
            <Table.Tr key={s.id} opacity={s.active ? 1 : 0.5}>
              <Table.Td>
                <Group gap="sm" wrap="nowrap">
                  <Avatar color={s.role === 'admin' ? 'violet' : 'emerald'} radius="xl" size={34}>
                    {initials(s.fullName)}
                  </Avatar>
                  <Text fw={600}>{s.fullName}</Text>
                  {s.id === user.id && <Badge variant="light">You</Badge>}
                  {!s.active && <Badge color="gray">Can’t sign in</Badge>}
                </Group>
              </Table.Td>
              <Table.Td>{s.username}</Table.Td>
              <Table.Td>{ROLE_LABEL[s.role]}</Table.Td>
              <Table.Td>{formatDateTime(s.lastLoginAt)}</Table.Td>
              <Table.Td>
                <Group gap="xs" justify="flex-end">
                  <Button size="xs" variant="default" onClick={() => setEditing(s)}>
                    Edit
                  </Button>
                  <Button size="xs" variant="default" onClick={() => setResetting(s)}>
                    Reset password
                  </Button>
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      </Card>

      <Modal opened={editing !== null} onClose={() => setEditing(null)} title={<Text fw={700}>{editing === 'new' ? 'Add staff' : 'Edit staff'}</Text>}>
        {editing !== null && (
          <StaffForm
            member={editing === 'new' ? null : editing}
            onDone={() => {
              setEditing(null)
              load()
            }}
          />
        )}
      </Modal>
      <Modal opened={resetting !== null} onClose={() => setResetting(null)} title={<Text fw={700}>Reset password for {resetting?.fullName}</Text>}>
        {resetting && <ResetPasswordForm member={resetting} onDone={() => setResetting(null)} />}
      </Modal>
    </Stack>
  )
}

function StaffForm({ member, onDone }: { member: StaffMember | null; onDone(): void }) {
  const [fullName, setFullName] = useState(member?.fullName ?? '')
  const [username, setUsername] = useState(member?.username ?? '')
  const [role, setRole] = useState<Role>(member?.role ?? 'reception')
  const [active, setActive] = useState(member?.active ?? true)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (member) await call('staff:update', member.id, { fullName, role, active })
      else await call('staff:create', { fullName, username, role, password })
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
        <TextInput label="Name" value={fullName} onChange={(e) => setFullName(e.currentTarget.value)} required autoFocus />
        <TextInput label="User name" value={username} onChange={(e) => setUsername(e.currentTarget.value)} disabled={Boolean(member)} required />
        <div>
          <Text size="sm" fw={500} mb={4}>
            Role
          </Text>
          <SegmentedControl
            value={role}
            onChange={(v) => setRole(v as Role)}
            data={[
              { value: 'reception', label: 'Reception' },
              { value: 'admin', label: 'Administrator' }
            ]}
          />
        </div>
        {member ? (
          <Switch checked={active} onChange={(e) => setActive(e.currentTarget.checked)} label="Can sign in" />
        ) : (
          <PasswordInput
            label="First password"
            description="Tell them in person; they can change it after signing in."
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            required
          />
        )}
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button type="submit" loading={busy}>
            Save
          </Button>
        </Group>
      </Stack>
    </form>
  )
}

function ResetPasswordForm({ member, onDone }: { member: StaffMember; onDone(): void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await call('staff:resetPassword', member.id, password)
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
        <PasswordInput label="New password" value={password} onChange={(e) => setPassword(e.currentTarget.value)} required autoFocus />
        <Text size="sm" c="dimmed">
          This also unlocks the account if it was locked after wrong passwords.
        </Text>
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button type="submit" loading={busy}>
            Set password
          </Button>
        </Group>
      </Stack>
    </form>
  )
}
