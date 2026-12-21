import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Badge, Box, Button, Card, Group, Loader, SimpleGrid, Table, Tabs, Text } from '@mantine/core'
import { useInterval } from '@mantine/hooks'
import { IconAlertTriangle, IconCalendarPlus, IconCircleCheck, IconDoorEnter, IconRefresh, IconShieldLock, IconUserPlus } from '@tabler/icons-react'
import { useNavigate } from 'react-router-dom'
import type { AppointmentStatus, DayAppointment, DaySchedule } from '@shared/appointments'
import type { SystemStatus } from '@shared/ipc'
import { call, errorMessage } from '../api'
import { formatRupees, GENDER_LABEL } from '../format'
import { PageHeader, StatCard, StatusBadge } from '../components/ui'

type Filter = 'all' | 'waiting' | 'in_clinic' | 'done' | 'missed'

const FILTERS: Array<{ value: Filter; label: string; statuses: AppointmentStatus[] }> = [
  { value: 'all', label: 'All', statuses: ['booked', 'checked_in', 'completed', 'cancelled', 'no_show'] },
  { value: 'waiting', label: 'Yet to arrive', statuses: ['booked'] },
  { value: 'in_clinic', label: 'In clinic', statuses: ['checked_in'] },
  { value: 'done', label: 'Completed', statuses: ['completed'] },
  { value: 'missed', label: 'Cancelled / no-show', statuses: ['cancelled', 'no_show'] }
]

function time(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
}

function longDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  })
}

/**
 * The front desk's home: today's appointments in time order, grouped by where each patient is
 * (pattern from Ottehr's tracking board). Refreshes every minute.
 */
export function Today() {
  const navigate = useNavigate()
  const [day, setDay] = useState<DaySchedule | null>(null)
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [now, setNow] = useState(() => new Date())

  const load = useCallback(() => {
    setNow(new Date())
    Promise.all([call('appointments:day', ''), call('system:status')]).then(
      ([d, s]) => {
        setDay(d)
        setStatus(s)
        setError(null)
      },
      (e) => setError(errorMessage(e))
    )
  }, [])
  useEffect(load, [load])
  const interval = useInterval(load, 60_000)
  useEffect(() => {
    interval.start()
    return interval.stop
  }, [interval])

  async function quick(id: number, action: 'check_in' | 'complete') {
    try {
      setActionError(null)
      await call('appointments:status', id, action)
      load()
    } catch (e) {
      setActionError(errorMessage(e))
    }
  }

  const rows = useMemo(() => {
    const statuses = FILTERS.find((f) => f.value === filter)!.statuses
    return day?.appointments.filter((a) => statuses.includes(a.status)) ?? []
  }, [day, filter])

  // The next patient due: first booked appointment from now on (highlighted like Ottehr's "ready" rows).
  const nextId = useMemo(() => day?.appointments.find((a) => a.status === 'booked' && new Date(a.startsAt) >= new Date(now.getTime() - 15 * 60000))?.id, [day, now])

  if (error) {
    return (
      <Alert color="red" icon={<IconAlertTriangle />} title="Could not read today’s list">
        {error}
      </Alert>
    )
  }
  if (!day || !status) return <Loader />

  const c = day.counts
  const expected = c.booked + c.checked_in + c.completed
  const countFor = (f: (typeof FILTERS)[number]) => f.statuses.reduce((n, s) => n + c[s], 0)

  return (
    <Box style={{ display: 'flex', flexDirection: 'column', gap: 'var(--mantine-spacing-lg)' }}>
      <PageHeader
        title="Today"
        subtitle={
          <Group gap="xs" component="span">
            <span>
              {longDate(day.date)} · {status.clinicName}
            </span>
            {status.syntheticData && (
              <Badge color="yellow" variant="light" leftSection={<IconAlertTriangle size={12} />}>
                Test data
              </Badge>
            )}
          </Group>
        }
        actions={
          <>
            <Button variant="default" leftSection={<IconRefresh size={18} />} onClick={load}>
              Refresh
            </Button>
            <Button variant="default" leftSection={<IconUserPlus size={18} />} onClick={() => navigate('/patients?new=1')}>
              New patient
            </Button>
            <Button leftSection={<IconCalendarPlus size={18} />} onClick={() => navigate('/calendar/new')}>
              Book appointment
            </Button>
          </>
        }
      />

      <SimpleGrid cols={4}>
        <StatCard label="Expected today" value={expected} hint={`${c.cancelled} cancelled · ${c.no_show} no-show`} />
        <StatCard label="Yet to arrive" value={c.booked} color="blue.7" />
        <StatCard label="In clinic now" value={c.checked_in} color="yellow.8" />
        <StatCard label="Completed" value={c.completed} color="emerald.8" />
      </SimpleGrid>

      {actionError && (
        <Alert color="red" icon={<IconAlertTriangle size={18} />} withCloseButton onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}
      <Card padding={0}>
        <Tabs value={filter} onChange={(v) => setFilter((v as Filter) ?? 'all')} px="md" pt="xs">
          <Tabs.List>
            {FILTERS.map((f) => (
              <Tabs.Tab key={f.value} value={f.value} fw={600} rightSection={<Badge variant="light" color="gray" size="sm" circle={false}>{countFor(f)}</Badge>}>
                {f.label}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>
        {rows.length === 0 ? (
          <Text c="dimmed" ta="center" py={48}>
            Nobody in this list.
          </Text>
        ) : (
          <Table highlightOnHover fz="md">
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={110}>Time</Table.Th>
                <Table.Th>Patient</Table.Th>
                <Table.Th>Services</Table.Th>
                <Table.Th w={150}>Status</Table.Th>
                <Table.Th w={120} ta="right">
                  Amount
                </Table.Th>
                <Table.Th w={150} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((a) => (
                <Row key={a.id} a={a} next={a.id === nextId} onOpen={() => navigate(`/appointments/${a.id}`)} onAction={(action) => quick(a.id, action)} />
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Card>

      <Group gap={6} c="dimmed">
        <IconShieldLock size={14} />
        <Text size="xs">
          Clinic data is encrypted on this computer · app {status.appVersion} · schema {status.schemaVersion}
        </Text>
      </Group>
    </Box>
  )
}

function Row({ a, next, onOpen, onAction }: { a: DayAppointment; next: boolean; onOpen(): void; onAction(action: 'check_in' | 'complete'): void }) {
  const muted = a.status === 'cancelled' || a.status === 'no_show'
  return (
    <Table.Tr
      onClick={onOpen}
      style={{
        cursor: 'pointer',
        opacity: muted ? 0.55 : 1,
        boxShadow: next ? 'inset 4px 0 0 var(--mantine-color-emerald-6)' : undefined,
        background: next ? 'var(--mantine-color-emerald-0)' : undefined
      }}
    >
      <Table.Td>
        <Text fw={700}>{time(a.startsAt)}</Text>
        {next && (
          <Text size="xs" c="emerald.8" fw={600}>
            Next
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <Text fw={600}>{a.patient.fullName}</Text>
        <Text size="sm" c="dimmed">
          {a.patient.patientCode} · {a.patient.age ?? '—'} yrs · {GENDER_LABEL[a.patient.gender]}
        </Text>
      </Table.Td>
      <Table.Td>
        <Text size="sm">{a.services || '—'}</Text>
        {a.remarks && (
          <Text size="xs" c="dimmed">
            {a.remarks}
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <StatusBadge status={a.status} />
      </Table.Td>
      <Table.Td ta="right">{formatRupees(a.totalPaise)}</Table.Td>
      <Table.Td ta="right" onClick={(e) => e.stopPropagation()}>
        {a.status === 'booked' && (
          <Button size="xs" variant="light" leftSection={<IconDoorEnter size={14} />} onClick={() => onAction('check_in')}>
            Check in
          </Button>
        )}
        {a.status === 'checked_in' && (
          <Button size="xs" leftSection={<IconCircleCheck size={14} />} onClick={() => onAction('complete')}>
            Completed
          </Button>
        )}
      </Table.Td>
    </Table.Tr>
  )
}
