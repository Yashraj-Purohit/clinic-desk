import { useCallback, useEffect, useState } from 'react'
import { Alert, Avatar, Badge, Button, Card, Group, Loader, Modal, Select, SimpleGrid, Stack, Table, Text, Textarea, Title } from '@mantine/core'
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconCalendarTime,
  IconCheck,
  IconCircleCheck,
  IconDoorEnter,
  IconEdit,
  IconReceipt,
  IconUserX,
  IconX
} from '@tabler/icons-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { allowedActions, type AppointmentDetail as Detail, type BookingOptions, type StatusAction } from '@shared/appointments'
import { istDate, istTime } from '@shared/dates'
import { call, errorMessage } from '../api'
import { formatDateTime, formatRupees, formatTime, GENDER_LABEL, longDate } from '../format'
import { initials, PageHeader, StatusBadge } from '../components/ui'
import { BillDialog } from '../components/BillDialog'
import { SlotPicker } from '../components/SlotPicker'
import { areaMissing, draftFromLine, toLineInputs, VisitLinesEditor, type DraftLine } from '../components/VisitLinesEditor'

const ACTION_BUTTON: Record<Exclude<StatusAction, 'cancel'>, { label: string; icon: typeof IconCheck; variant: string; color?: string }> = {
  check_in: { label: 'Check in', icon: IconDoorEnter, variant: 'filled' },
  complete: { label: 'Mark completed', icon: IconCircleCheck, variant: 'filled' },
  no_show: { label: 'No show', icon: IconUserX, variant: 'default' },
  undo: { label: 'Undo', icon: IconArrowBackUp, variant: 'default' }
}

const UNDO_LABEL: Record<string, string> = {
  checked_in: 'Undo check-in',
  completed: 'Reopen visit',
  no_show: 'Undo no-show'
}

export function AppointmentDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [appt, setAppt] = useState<Detail | null>(null)
  const [options, setOptions] = useState<BookingOptions | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>((location.state as { booked?: boolean } | null)?.booked ? 'Appointment booked.' : null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'cancel' | 'move' | 'services' | 'bill' | null>(null)

  const load = useCallback(() => {
    call('appointments:get', Number(id)).then(setAppt, (e) => setError(errorMessage(e)))
  }, [id])
  useEffect(load, [load])
  useEffect(() => {
    call('appointments:options').then(setOptions, () => undefined)
  }, [])

  async function act(action: StatusAction, reason?: string) {
    setBusy(action)
    setError(null)
    setNotice(null)
    try {
      setAppt(await call('appointments:status', Number(id), action, reason))
      setDialog(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  if (!appt) return error ? <Alert color="red">{error}</Alert> : <Loader />

  const { billed } = appt
  // Once billed, the check-in and the visit stand until the bill is cancelled.
  const actions = allowedActions(appt.status).filter((a) => !billed || a === 'complete')
  const canBill = appt.status === 'completed' || appt.status === 'checked_in' || (appt.status === 'booked' && istDate(new Date(appt.startsAt)) <= istDate(new Date()))
  const editable = !billed && (appt.status === 'booked' || appt.status === 'checked_in' || appt.status === 'completed')
  const p = appt.patient
  const tax = appt.lines.reduce((s, l) => s + l.taxPaise, 0)

  return (
    <Stack gap="xl">
      <PageHeader crumbs={[{ label: 'Appointments', to: `/calendar?date=${istDate(new Date(appt.startsAt))}` }, { label: appt.refNo }]} title={`Appointment ${appt.refNo}`} />

      {notice && (
        <Alert color="leaf" icon={<IconCheck size={18} />} withCloseButton onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {error && (
        <Alert color="red" icon={<IconAlertTriangle size={18} />} withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Card>
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Group gap="md" wrap="nowrap" style={{ cursor: 'pointer' }} onClick={() => navigate(`/patients/${p.id}`)}>
            <Avatar size={56} radius="xl" color="leaf">
              {initials(p.fullName)}
            </Avatar>
            <div>
              <Title order={3}>{p.fullName}</Title>
              <Text c="dimmed">
                {p.patientCode} · {[p.age !== null ? `${p.age} yrs` : null, GENDER_LABEL[p.gender], p.mobile].filter(Boolean).join(' · ')}
              </Text>
            </div>
          </Group>
          <StatusBadge status={appt.status} />
        </Group>

        <SimpleGrid cols={{ base: 2, md: 4 }} mt="lg">
          <div>
            <Text size="xs" c="dimmed" tt="uppercase" fw={700}>
              When
            </Text>
            <Text fw={600}>{longDate(istDate(new Date(appt.startsAt)))}</Text>
            <Text>
              {formatTime(appt.startsAt)} · {appt.durationMin} min
            </Text>
          </div>
          <div>
            <Text size="xs" c="dimmed" tt="uppercase" fw={700}>
              Doctor
            </Text>
            <Text fw={600}>{appt.doctor.fullName}</Text>
          </div>
          <div>
            <Text size="xs" c="dimmed" tt="uppercase" fw={700}>
              Progress
            </Text>
            <Text size="sm">Checked in: {appt.checkedInAt ? formatTime(appt.checkedInAt) : '—'}</Text>
            <Text size="sm">Completed: {appt.completedAt ? formatTime(appt.completedAt) : '—'}</Text>
          </div>
          <div>
            <Text size="xs" c="dimmed" tt="uppercase" fw={700}>
              Remarks
            </Text>
            <Text size="sm">{appt.remarks ?? '—'}</Text>
          </div>
        </SimpleGrid>

        {appt.status === 'cancelled' && (
          <Alert mt="lg" color="gray" icon={<IconX size={18} />}>
            Cancelled {appt.cancelledAt ? formatDateTime(appt.cancelledAt) : ''}: {appt.cancelReason}
          </Alert>
        )}

        {actions.length > 0 && (
          <Group mt="lg" gap="sm">
            {actions
              .filter((a): a is Exclude<StatusAction, 'cancel'> => a !== 'cancel')
              .map((a) => {
                const b = ACTION_BUTTON[a]
                const I = b.icon
                return (
                  <Button key={a} variant={b.variant} leftSection={<I size={18} />} loading={busy === a} onClick={() => void act(a)}>
                    {a === 'undo' ? UNDO_LABEL[appt.status] : b.label}
                  </Button>
                )
              })}
            {appt.status === 'booked' && (
              <Button variant="default" leftSection={<IconCalendarTime size={18} />} onClick={() => setDialog('move')}>
                Reschedule
              </Button>
            )}
            {actions.includes('cancel') && (
              <Button variant="subtle" color="red" leftSection={<IconX size={18} />} onClick={() => setDialog('cancel')}>
                Cancel appointment
              </Button>
            )}
          </Group>
        )}
      </Card>

      <Card>
        <Group justify="space-between" mb="sm">
          <Title order={4}>Services</Title>
          {editable && options && (
            <Button variant="light" size="xs" leftSection={<IconEdit size={14} />} onClick={() => setDialog('services')}>
              Change services
            </Button>
          )}
          {billed && <Badge color="gray">Billed</Badge>}
        </Group>
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Service</Table.Th>
              <Table.Th ta="right">Qty</Table.Th>
              <Table.Th ta="right">Price</Table.Th>
              <Table.Th ta="right">Discount</Table.Th>
              <Table.Th ta="right">GST included</Table.Th>
              <Table.Th ta="right">Amount</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {appt.lines.map((l) => (
              <Table.Tr key={l.id}>
                <Table.Td>
                  {l.name}
                  {l.hsn && (
                    <Text size="xs" c="dimmed">
                      HSN/SAC {l.hsn}
                    </Text>
                  )}
                </Table.Td>
                <Table.Td ta="right">{l.qty}</Table.Td>
                <Table.Td ta="right">{formatRupees(l.unitPricePaise)}</Table.Td>
                <Table.Td ta="right">{l.discountPaise ? `−${formatRupees(l.discountPaise)}${l.discountType === 'pct' ? ` (${(l.discountValue ?? 0) / 100}%)` : ''}` : '—'}</Table.Td>
                <Table.Td ta="right">{l.taxRateBp ? `${formatRupees(l.taxPaise)} (${l.taxRateBp / 100}%)` : '—'}</Table.Td>
                <Table.Td ta="right" fw={600}>
                  {formatRupees(l.totalPaise)}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
          <Table.Tfoot>
            <Table.Tr>
              <Table.Td colSpan={5} ta="right" c="dimmed">
                {tax > 0 && `Includes GST of ${formatRupees(tax)}`}
              </Table.Td>
              <Table.Td ta="right" fw={800} fz="lg">
                {formatRupees(appt.totalPaise)}
              </Table.Td>
            </Table.Tr>
          </Table.Tfoot>
        </Table>
        {(canBill || appt.invoiceId) && (
          <Group justify="flex-end" mt="md">
            {appt.invoiceId ? (
              <Button leftSection={<IconReceipt size={18} />} onClick={() => navigate(`/billing/${appt.invoiceId}`)}>
                View invoice
              </Button>
            ) : (
              <Button leftSection={<IconReceipt size={18} />} onClick={() => setDialog('bill')}>
                Bill this visit
              </Button>
            )}
          </Group>
        )}
      </Card>

      {dialog === 'bill' && <BillDialog visit={appt} onClose={() => setDialog(null)} />}
      <CancelDialog opened={dialog === 'cancel'} onClose={() => setDialog(null)} busy={busy === 'cancel'} onConfirm={(r) => void act('cancel', r)} />
      {options && dialog === 'move' && (
        <RescheduleDialog
          appt={appt}
          options={options}
          onClose={() => setDialog(null)}
          onDone={(a) => {
            setAppt(a)
            setDialog(null)
            setNotice(`Moved to ${longDate(istDate(new Date(a.startsAt)))}, ${formatTime(a.startsAt)}.`)
          }}
        />
      )}
      {options && dialog === 'services' && (
        <ServicesDialog
          appt={appt}
          options={options}
          onClose={() => setDialog(null)}
          onDone={(a) => {
            setAppt(a)
            setDialog(null)
            setNotice('Services updated.')
          }}
        />
      )}
    </Stack>
  )
}

const CANCEL_REASONS = ['Patient asked to cancel', 'Patient not reachable', 'Doctor unavailable', 'Booked by mistake']

function CancelDialog({ opened, onClose, onConfirm, busy }: { opened: boolean; onClose(): void; onConfirm(reason: string): void; busy: boolean }) {
  const [choice, setChoice] = useState<string | null>(null)
  const [other, setOther] = useState('')
  const reason = choice === 'Other' ? other.trim() : choice
  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={700}>Cancel this appointment?</Text>}>
      <Stack>
        <Select label="Reason" withAsterisk data={[...CANCEL_REASONS, 'Other']} value={choice} onChange={setChoice} placeholder="Choose a reason" />
        {choice === 'Other' && <Textarea label="Describe the reason" withAsterisk maxLength={200} value={other} onChange={(e) => setOther(e.currentTarget.value)} />}
        <Text size="sm" c="dimmed">
          A cancelled appointment stays on record and can’t be reopened. Book a new one if they come later.
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Keep it
          </Button>
          <Button color="red" disabled={!reason} loading={busy} onClick={() => reason && onConfirm(reason)}>
            Cancel appointment
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

function RescheduleDialog({ appt, options, onClose, onDone }: { appt: Detail; options: BookingOptions; onClose(): void; onDone(a: Detail): void }) {
  const today = istDate(new Date())
  const current = istDate(new Date(appt.startsAt))
  const [date, setDate] = useState(current < today ? today : current)
  const [time, setTime] = useState<string | null>(current < today ? null : istTime(new Date(appt.startsAt)))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  async function save() {
    if (!time) return
    setSaving(true)
    try {
      onDone(await call('appointments:reschedule', appt.id, { date, time, durationMin: appt.durationMin }))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal opened onClose={onClose} size={860} title={<Text fw={700}>Reschedule {appt.patient.fullName}</Text>}>
      <Stack>
        <SlotPicker hours={options.hours} date={date} time={time} ignoreAppointmentId={appt.id} onChange={(d, t) => { setDate(d); setTime(t) }} />
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Close
          </Button>
          <Button disabled={!time} loading={saving} onClick={() => void save()}>
            Move appointment
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

function ServicesDialog({ appt, options, onClose, onDone }: { appt: Detail; options: BookingOptions; onClose(): void; onDone(a: Detail): void }) {
  const [lines, setLines] = useState<DraftLine[]>(() => appt.lines.map(draftFromLine))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  async function save() {
    setSaving(true)
    try {
      onDone(await call('appointments:updateLines', appt.id, toLineInputs(lines)))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal opened onClose={onClose} size={900} title={<Text fw={700}>Services for {appt.patient.fullName}</Text>}>
      <Stack>
        <VisitLinesEditor lines={lines} onChange={setLines} services={options.services} rules={options.rules} />
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Close
          </Button>
          <Button loading={saving} disabled={!lines.some((l) => l.serviceId) || areaMissing(lines, options.services)} onClick={() => void save()}>
            Save services
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
