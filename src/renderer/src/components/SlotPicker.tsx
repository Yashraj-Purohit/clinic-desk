import { useEffect, useMemo, useState } from 'react'
import { Box, Group, Loader, SimpleGrid, Stack, Text, UnstyledButton } from '@mantine/core'
import { DatePicker } from '@mantine/dates'
import type { ClinicHours, DaySchedule } from '@shared/appointments'
import { istDate, istTime } from '@shared/dates'
import { call } from '../api'
import { longDate, slotLabel } from '../format'

function slots(hours: ClinicHours): string[] {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
  const out: string[] = []
  for (let m = toMin(hours.start); m < toMin(hours.end); m += hours.slotMin) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
  }
  return out
}

/**
 * Month calendar beside the day's time slots (layout from Easy!Appointments).
 * Each slot shows how many patients are already booked in it; double-booking is allowed
 * because walk-ins and short follow-ups share slots.
 */
export function SlotPicker({
  hours,
  date,
  time,
  onChange,
  ignoreAppointmentId
}: {
  hours: ClinicHours
  date: string
  time: string | null
  onChange(date: string, time: string | null): void
  ignoreAppointmentId?: number
}) {
  const [schedule, setSchedule] = useState<DaySchedule | null>(null)
  const today = istDate(new Date())
  const nowTime = istTime(new Date())

  useEffect(() => {
    let live = true
    setSchedule(null)
    call('appointments:day', date).then((s) => live && setSchedule(s), () => live && setSchedule({ date, appointments: [], counts: { booked: 0, checked_in: 0, completed: 0, cancelled: 0, no_show: 0 } }))
    return () => {
      live = false
    }
  }, [date])

  const taken = useMemo(() => {
    const map = new Map<string, number>()
    for (const a of schedule?.appointments ?? []) {
      if (a.status === 'cancelled' || a.status === 'no_show' || a.id === ignoreAppointmentId) continue
      const t = istTime(new Date(a.startsAt))
      map.set(t, (map.get(t) ?? 0) + 1)
    }
    return map
  }, [schedule, ignoreAppointmentId])

  return (
    <Group align="flex-start" gap="xl" wrap="nowrap">
      <DatePicker
        aria-label="Date"
        value={date}
        minDate={today}
        onChange={(d) => d && onChange(d, null)}
        firstDayOfWeek={1}
        size="md"
      />
      <Stack gap="xs" style={{ flex: 1, minWidth: 0 }}>
        <Text fw={600}>{longDate(date)}</Text>
        {!schedule ? (
          <Loader size="sm" />
        ) : (
          <Box mah={340} style={{ overflowY: 'auto' }} pr={4}>
            <SimpleGrid cols={4} spacing={6} verticalSpacing={6} role="listbox" aria-label="Time">
              {slots(hours).map((s) => {
                const past = date === today && s < nowTime.slice(0, 5) && s !== time
                const n = taken.get(s) ?? 0
                const selected = s === time
                return (
                  <UnstyledButton
                    key={s}
                    role="option"
                    aria-selected={selected}
                    disabled={past}
                    onClick={() => onChange(date, s)}
                    py={6}
                    px={8}
                    style={{
                      borderRadius: 8,
                      textAlign: 'center',
                      border: `1px solid ${selected ? 'var(--mantine-color-emerald-6)' : 'var(--mantine-color-gray-3)'}`,
                      background: selected ? 'var(--mantine-color-emerald-6)' : past ? 'var(--mantine-color-gray-1)' : 'white',
                      color: selected ? 'white' : past ? 'var(--mantine-color-gray-5)' : undefined,
                      cursor: past ? 'not-allowed' : 'pointer'
                    }}
                  >
                    <Text size="sm" fw={600} inherit>
                      {slotLabel(s)}
                    </Text>
                    <Text size="xs" inherit c={selected ? 'white' : n ? 'orange.7' : 'dimmed'}>
                      {n ? `${n} booked` : 'Free'}
                    </Text>
                  </UnstyledButton>
                )
              })}
            </SimpleGrid>
          </Box>
        )}
      </Stack>
    </Group>
  )
}
