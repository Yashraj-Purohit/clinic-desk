import { useEffect, useState } from 'react'
import { Alert, Button, Card, Group, Loader, Modal, Select, Stack, Text, Textarea, Title } from '@mantine/core'
import { IconAlertTriangle, IconCalendarCheck } from '@tabler/icons-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { BookingOptions } from '@shared/appointments'
import { istDate } from '@shared/dates'
import { call, ClinicError, errorMessage } from '../api'
import { formatDateTime } from '../format'
import { PageHeader } from '../components/ui'
import { PatientPicker, toPicked, type PickedPatient } from '../components/PatientPicker'
import { SlotPicker } from '../components/SlotPicker'
import { areaMissing, emptyLine, toLineInputs, VisitLinesEditor, type DraftLine } from '../components/VisitLinesEditor'

const DURATIONS = [10, 15, 20, 30, 45, 60, 90, 120].map((m) => ({ value: String(m), label: m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? 's' : ''}`.replace('1.5 hours', '1½ hours') }))

function Section({ step, title, children }: { step: number; title: string; children: React.ReactNode }) {
  return (
    <Card>
      <Group gap="sm" mb="md">
        <Text fw={800} c="leaf.7" fz="lg">
          {step}
        </Text>
        <Title order={4}>{title}</Title>
      </Group>
      {children}
    </Card>
  )
}

export function BookAppointment() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [options, setOptions] = useState<BookingOptions | null>(null)
  const [patient, setPatient] = useState<PickedPatient | null>(null)
  const [date, setDate] = useState(params.get('date') ?? istDate(new Date()))
  const [time, setTime] = useState<string | null>(null)
  const [duration, setDuration] = useState('15')
  const [doctorId, setDoctorId] = useState<string | null>(null)
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()])
  const [remarks, setRemarks] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [sameDay, setSameDay] = useState<Array<{ refNo: string; startsAt: string }> | null>(null)

  useEffect(() => {
    call('appointments:options').then((o) => {
      setOptions(o)
      if (o.doctors.length === 1) setDoctorId(String(o.doctors[0].id))
      const consult = o.services.find((s) => s.category === 'consultation' && !s.isOther)
      if (consult) setLines([emptyLine(consult.id)])
    }, (e) => setError(errorMessage(e)))
    const pid = Number(params.get('patient'))
    if (pid) call('patients:get', pid).then((p) => setPatient(toPicked(p)), () => undefined)
  }, [params])

  const missing = !patient ? 'Choose the patient' : !time ? 'Choose a time' : !doctorId ? 'Choose the doctor' : !lines.some((l) => l.serviceId) ? 'Choose at least one service' : areaMissing(lines, options?.services ?? []) ? 'Choose the type or area' : null

  async function save(confirmedSameDay: boolean) {
    if (!patient || !time || !doctorId) return
    setSaving(true)
    setError(null)
    try {
      const appt = await call(
        'appointments:book',
        { patientId: patient.id, doctorId: Number(doctorId), date, time, durationMin: Number(duration), remarks: remarks.trim() || null, lines: toLineInputs(lines) },
        confirmedSameDay
      )
      navigate(`/appointments/${appt.id}`, { replace: true, state: { booked: true } })
    } catch (e) {
      if (e instanceof ClinicError && e.code === 'DUPLICATE') setSameDay(e.details as Array<{ refNo: string; startsAt: string }>)
      else setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  if (!options) return error ? <Alert color="red">{error}</Alert> : <Loader />

  return (
    <>
      <Stack gap="lg">
        <PageHeader crumbs={[{ label: 'Appointments', to: '/calendar' }, { label: 'Book' }]} title="Book an appointment" />
        <Section step={1} title="Patient">
          <PatientPicker value={patient} onChange={setPatient} />
          {!patient && (
            <Text size="sm" c="dimmed" mt="xs">
              New patient? <Button variant="subtle" size="compact-sm" onClick={() => navigate('/patients?new=1')}>Register them first</Button>
            </Text>
          )}
        </Section>

        <Section step={2} title="Date and time">
          <SlotPicker hours={options.hours} date={date} time={time} onChange={(d, t) => { setDate(d); setTime(t) }} />
          <Group mt="md" grow maw={520}>
            <Select label="Length" data={DURATIONS} value={duration} onChange={(v) => v && setDuration(v)} allowDeselect={false} />
            {options.doctors.length > 1 && <Select label="Doctor" withAsterisk data={options.doctors.map((d) => ({ value: String(d.id), label: d.fullName }))} value={doctorId} onChange={setDoctorId} />}
          </Group>
        </Section>

        <Section step={3} title="Services">
          <VisitLinesEditor lines={lines} onChange={setLines} services={options.services} rules={options.rules} />
          <Textarea mt="md" label="Remarks" placeholder="Anything the desk or doctor should know (optional)" autosize minRows={2} maxLength={300} value={remarks} onChange={(e) => setRemarks(e.currentTarget.value)} />
        </Section>

        {error && (
          <Alert color="red" icon={<IconAlertTriangle size={18} />}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={() => navigate(-1)}>
            Cancel
          </Button>
          <Button size="md" leftSection={<IconCalendarCheck size={18} />} disabled={Boolean(missing)} loading={saving} onClick={() => void save(false)}>
            {missing ?? 'Book appointment'}
          </Button>
        </Group>
      </Stack>

      <Modal opened={sameDay !== null} onClose={() => setSameDay(null)} title={<Text fw={700}>Already booked that day</Text>}>
        <Stack>
          <Text>
            {patient?.fullName} already has {sameDay?.length === 1 ? 'an appointment' : 'appointments'} on this day:
          </Text>
          {sameDay?.map((s) => (
            <Text key={s.refNo} fw={600}>
              {formatDateTime(s.startsAt)} ({s.refNo})
            </Text>
          ))}
          <Text size="sm" c="dimmed">
            Book another one only if they really need a second visit, for example a procedure after the consultation.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setSameDay(null)}>
              Go back
            </Button>
            <Button onClick={() => { setSameDay(null); void save(true) }}>Book a second visit</Button>
          </Group>
        </Stack>
      </Modal>
    </>
  )
}
