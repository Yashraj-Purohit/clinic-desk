import { useEffect, useState } from 'react'
import { ActionIcon, Alert, Badge, Box, Button, Card, Group, Loader, SegmentedControl, SimpleGrid, Stack, Table, Text, UnstyledButton } from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { IconCalendarPlus, IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { DayAppointment, DaySchedule } from '@shared/appointments'
import { addDays, istDate } from '@shared/dates'
import { call, errorMessage } from '../api'
import { formatRupees, formatTime, GENDER_LABEL, longDate, STATUS_LABEL } from '../format'
import { PageHeader, StatusBadge } from '../components/ui'

type View = 'day' | 'week'

/** Monday of the week containing an IST date. */
function weekStart(date: string): string {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay() // 0 = Sunday
  return addDays(date, -((dow + 6) % 7))
}

function shortDay(date: string): { weekday: string; day: string } {
  const d = new Date(`${date}T12:00:00+05:30`)
  return {
    weekday: d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' }),
    day: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
  }
}

const faded = (a: DayAppointment) => a.status === 'cancelled' || a.status === 'no_show'

export function Calendar() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const today = istDate(new Date())
  const date = params.get('date') ?? today
  const view: View = params.get('view') === 'week' ? 'week' : 'day'
  const go = (next: { date?: string; view?: View }) => setParams({ date: next.date ?? date, view: next.view ?? view }, { replace: true })
  const step = view === 'week' ? 7 : 1

  const [days, setDays] = useState<DaySchedule[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setError(null)
    const req = view === 'week' ? call('appointments:week', weekStart(date)) : call('appointments:day', date).then((d) => [d])
    req.then((d) => live && setDays(d), (e) => {
      if (!live) return
      setDays(null)
      setError(errorMessage(e))
    })
    return () => {
      live = false
    }
  }, [date, view])

  // Until the new dates arrive, the old ones stay on screen, faded, so the page doesn't jump.
  const current = view === 'week' ? days?.length === 7 && days[0].date === weekStart(date) : days?.length === 1 && days[0].date === date

  const title = view === 'day' ? longDate(date) : `Week of ${longDate(weekStart(date))}`

  return (
    <Stack gap="xl">
      <PageHeader
        title="Appointments"
        subtitle={title}
        actions={
          <Button leftSection={<IconCalendarPlus size={18} />} onClick={() => navigate(`/calendar/new?date=${date < today ? today : date}`)}>
            Book appointment
          </Button>
        }
      />

      <Card padding="sm">
        <Group justify="space-between">
          <Group gap="xs">
            <ActionIcon variant="default" size="lg" aria-label={view === 'week' ? 'Previous week' : 'Previous day'} onClick={() => go({ date: addDays(date, -step) })}>
              <IconChevronLeft size={18} />
            </ActionIcon>
            <Button variant="default" onClick={() => go({ date: today })}>
              Today
            </Button>
            <ActionIcon variant="default" size="lg" aria-label={view === 'week' ? 'Next week' : 'Next day'} onClick={() => go({ date: addDays(date, step) })}>
              <IconChevronRight size={18} />
            </ActionIcon>
            <DatePickerInput aria-label="Go to date" value={date} onChange={(d) => d && go({ date: d })} valueFormat="D MMM YYYY" w={150} firstDayOfWeek={1} />
          </Group>
          <SegmentedControl
            aria-label="View"
            value={view}
            onChange={(v) => go({ view: v as View })}
            data={[
              { value: 'day', label: 'Day' },
              { value: 'week', label: 'Week' }
            ]}
          />
        </Group>
      </Card>

      {error && <Alert color="red">{error}</Alert>}
      {days ? (
        <div className={current ? undefined : 'stale'} aria-busy={!current}>
          {days.length === 1 ? <DayList day={days[0]} /> : <Week days={days} today={today} onPickDay={(d) => go({ date: d, view: 'day' })} />}
        </div>
      ) : (
        !error && <Loader />
      )}
    </Stack>
  )
}

function DayList({ day }: { day: DaySchedule }) {
  const navigate = useNavigate()
  if (day.appointments.length === 0) {
    return (
      <Card>
        <Text c="dimmed" ta="center" py="xl">
          No appointments on this day.
        </Text>
      </Card>
    )
  }
  const active = day.appointments.filter((a) => !faded(a))
  return (
    <Card padding={0}>
      <Group px="lg" py="sm" gap="xs">
        <Text fw={600}>{active.length} appointments</Text>
        {day.counts.cancelled + day.counts.no_show > 0 && (
          <Text c="dimmed" size="sm">
            · {day.counts.cancelled} cancelled, {day.counts.no_show} no-show
          </Text>
        )}
      </Group>
      <Table highlightOnHover layout="fixed">
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={125}>Time</Table.Th>
            <Table.Th>Patient</Table.Th>
            <Table.Th>Services</Table.Th>
            <Table.Th w={135}>Status</Table.Th>
            <Table.Th w={140} ta="right">Amount</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {day.appointments.map((a) => (
            <Table.Tr key={a.id} style={{ cursor: 'pointer', opacity: faded(a) ? 0.55 : 1 }} onClick={() => navigate(`/appointments/${a.id}`)}>
              <Table.Td>
                <Text fw={700} className="nowrap">
                  {formatTime(a.startsAt)}
                </Text>
                <Text size="xs" c="dimmed">
                  {a.durationMin} min
                </Text>
              </Table.Td>
              <Table.Td>
                <Text fw={600}>{a.patient.fullName}</Text>
                <Text size="xs" c="dimmed">
                  {a.patient.patientCode} · {[a.patient.age !== null ? `${a.patient.age} yrs` : null, GENDER_LABEL[a.patient.gender]].filter(Boolean).join(' · ')}
                </Text>
              </Table.Td>
              <Table.Td>
                <Text size="sm" lineClamp={3} title={a.services}>
                  {a.services}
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
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Card>
  )
}

function Week({ days, today, onPickDay }: { days: DaySchedule[]; today: string; onPickDay(date: string): void }) {
  const navigate = useNavigate()
  return (
    <SimpleGrid cols={7} spacing="xs">
      {days.map((d) => {
        const { weekday, day } = shortDay(d.date)
        const active = d.appointments.filter((a) => !faded(a))
        const isToday = d.date === today
        return (
          <Card key={d.date} padding="xs" style={{ borderColor: isToday ? 'var(--mantine-color-leaf-5)' : undefined, minHeight: 360 }}>
            <UnstyledButton onClick={() => onPickDay(d.date)} mb="xs" w="100%" aria-label={`Open ${longDate(d.date)}`}>
              <Group justify="space-between" wrap="nowrap" gap={4}>
                <div>
                  <Text size="xs" c={isToday ? 'leaf.7' : 'dimmed'} fw={700} tt="uppercase">
                    {weekday}
                  </Text>
                  <Text fw={700} className="nowrap">
                    {day}
                  </Text>
                </div>
                <Badge size="sm" px={5} variant="light" color={active.length ? 'leaf' : 'gray'}>
                  {active.length}
                </Badge>
              </Group>
            </UnstyledButton>
            <Stack gap={4}>
              {d.appointments.slice(0, 12).map((a) => (
                <UnstyledButton
                  key={a.id}
                  onClick={() => navigate(`/appointments/${a.id}`)}
                  px={6}
                  py={4}
                  style={{
                    borderRadius: 6,
                    borderLeft: `3px solid var(--mantine-color-${STATUS_LABEL[a.status].color}-5)`,
                    background: 'var(--mantine-color-gray-0)',
                    opacity: faded(a) ? 0.5 : 1
                  }}
                >
                  <Text size="xs" fw={700}>
                    {formatTime(a.startsAt)}
                  </Text>
                  <Text size="xs" truncate title={a.patient.fullName}>
                    {a.patient.fullName}
                  </Text>
                </UnstyledButton>
              ))}
              {d.appointments.length > 12 && (
                <Box>
                  <Button variant="subtle" size="compact-xs" onClick={() => onPickDay(d.date)}>
                    +{d.appointments.length - 12} more
                  </Button>
                </Box>
              )}
            </Stack>
          </Card>
        )
      })}
    </SimpleGrid>
  )
}
