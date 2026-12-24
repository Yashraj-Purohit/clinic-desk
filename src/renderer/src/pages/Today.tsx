import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Badge, Box, Button, Card, Group, Loader, Table, Tabs, Text } from '@mantine/core'
import { useInterval } from '@mantine/hooks'
import { IconAlertTriangle, IconCalendarPlus, IconShieldLock, IconUserPlus } from '@tabler/icons-react'
import { useNavigate } from 'react-router-dom'
import type { AppointmentStatus, DayAppointment, DaySchedule } from '@shared/appointments'
import type { SystemStatus } from '@shared/ipc'
import { call, errorMessage } from '../api'
import { formatRupees, formatTime, GENDER_LABEL, longDate } from '../format'
import { BillDialog } from '../components/BillDialog'
import { PageHeader, StatusBadge } from '../components/ui'

type Filter = 'all' | 'waiting' | 'in_clinic' | 'done' | 'missed'

const FILTERS: Array<{ value: Filter; label: string; statuses: AppointmentStatus[] }> = [
  { value: 'all', label: 'All', statuses: ['booked', 'checked_in', 'completed', 'cancelled', 'no_show'] },
  { value: 'waiting', label: 'Yet to arrive', statuses: ['booked'] },
  { value: 'in_clinic', label: 'In clinic', statuses: ['checked_in'] },
  { value: 'done', label: 'Completed', statuses: ['completed'] },
  { value: 'missed', label: 'Cancelled / no-show', statuses: ['cancelled', 'no_show'] }
]

/** A patient this long past their time and not checked in is shown as late. */
const LATE_MINUTES = 15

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
  const [billing, setBilling] = useState<DayAppointment | null>(null)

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
  const isLate = (a: DayAppointment) => a.status === 'booked' && new Date(a.startsAt).getTime() < now.getTime() - LATE_MINUTES * 60000
  const nextId = day?.appointments.find((a) => a.status === 'booked' && !isLate(a))?.id

  if (error) {
    return (
      <Alert color="red" icon={<IconAlertTriangle />} title="Could not read today’s list">
        {error}
      </Alert>
    )
  }
  if (!day || !status) return <Loader />

  const c = day.counts
  const countFor = (f: (typeof FILTERS)[number]) => f.statuses.reduce((n, s) => n + c[s], 0)

  return (
    <Box style={{ display: 'flex', flexDirection: 'column', gap: 'var(--mantine-spacing-xl)' }}>
      <PageHeader
        title="Today"
        subtitle={
          <Group gap="xs" component="span">
            <span>
              {longDate(day.date)} · {status.clinicName}
            </span>
            {status.syntheticData && (
              <Badge color="orange" variant="light" leftSection={<IconAlertTriangle size={12} />}>
                Test data
              </Badge>
            )}
          </Group>
        }
        actions={
          <>
            <Button variant="default" leftSection={<IconUserPlus size={18} />} onClick={() => navigate('/patients?new=1')}>
              New patient
            </Button>
            <Button leftSection={<IconCalendarPlus size={18} />} onClick={() => navigate('/calendar/new')}>
              Book appointment
            </Button>
          </>
        }
      />

      {actionError && (
        <Alert color="red" icon={<IconAlertTriangle size={18} />} withCloseButton onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}
      <Card padding={0}>
        <Tabs value={filter} onChange={(v) => setFilter((v as Filter) ?? 'all')} px="lg" pt="md">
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
          <Table highlightOnHover fz="md" layout="fixed">
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={{ base: 95, lg: 118 }}>Time</Table.Th>
                <Table.Th w={{ base: 'auto', lg: 250 }}>Patient</Table.Th>
                <Table.Th>Services</Table.Th>
                <Table.Th w={{ base: 125, lg: 142 }}>Status</Table.Th>
                <Table.Th w={{ base: 125, lg: 130 }} ta="right">
                  Amount
                </Table.Th>
                <Table.Th w={{ base: 165, lg: 225 }} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((a) => (
                <Row
                  key={a.id}
                  a={a}
                  note={a.id === nextId ? 'next' : isLate(a) ? 'late' : null}
                  onOpen={() => navigate(`/appointments/${a.id}`)}
                  onAction={(action) => (action === 'bill' ? setBilling(a) : void quick(a.id, action))}
                />
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Card>

      {billing && <BillDialog visit={billing} onClose={() => setBilling(null)} />}

      <Group gap={6} c="dimmed">
        <IconShieldLock size={14} />
        <Text size="xs">
          Clinic data is encrypted on this computer · app {status.appVersion} · schema {status.schemaVersion}
        </Text>
      </Group>
    </Box>
  )
}

interface RowProps {
  a: DayAppointment
  note: 'next' | 'late' | null
  onOpen(): void
  onAction(action: 'check_in' | 'complete' | 'bill'): void
}

function Row({ a, note, onOpen, onAction }: RowProps) {
  const next = note === 'next'
  const muted = a.status === 'cancelled' || a.status === 'no_show'
  return (
    <Table.Tr
      onClick={onOpen}
      style={{
        cursor: 'pointer',
        opacity: muted ? 0.55 : 1,
        boxShadow: next ? 'inset 4px 0 0 var(--mantine-color-leaf-6)' : undefined,
        background: next ? 'var(--mantine-color-leaf-0)' : undefined
      }}
    >
      <Table.Td>
        <Text fw={700} className="nowrap">{formatTime(a.startsAt)}</Text>
        {note && (
          <Text size="xs" c={next ? 'leaf.8' : 'orange.8'} fw={600}>
            {next ? 'Next' : 'Late'}
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <Text fw={600}>{a.patient.fullName}</Text>
        <Text size="sm" c="dimmed" mt={2}>
          {a.patient.patientCode} · {a.patient.age ?? '—'} yrs · {GENDER_LABEL[a.patient.gender]}
        </Text>
      </Table.Td>
      <Table.Td>
        <Text size="sm" lineClamp={3} title={a.services}>
          {a.services || '—'}
        </Text>
        {a.remarks && (
          <Text size="xs" c="dimmed" lineClamp={2} title={a.remarks}>
            {a.remarks}
          </Text>
        )}
      </Table.Td>
      <Table.Td>
        <StatusBadge status={a.status} />
      </Table.Td>
      <Table.Td ta="right">{formatRupees(a.totalPaise)}</Table.Td>
      <Table.Td ta="right" onClick={(e) => e.stopPropagation()}>
        <Group gap={6} justify="flex-end">
          {a.status === 'booked' && (
            <Button size="xs" variant="light" onClick={() => onAction('check_in')}>
              Check in
            </Button>
          )}
          {a.status === 'checked_in' && (
            <Button size="xs" onClick={() => onAction('complete')}>
              Mark completed
            </Button>
          )}
          {a.billed ? (
            <Text size="sm" c="dimmed">
              Billed
            </Text>
          ) : (
            !muted && (
              <Button size="xs" variant={a.status === 'completed' ? 'filled' : 'subtle'} onClick={() => onAction('bill')}>
                Bill
              </Button>
            )
          )}
        </Group>
      </Table.Td>
    </Table.Tr>
  )
}
