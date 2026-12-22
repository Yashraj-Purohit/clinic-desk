import { useState, type FormEvent } from 'react'
import { Alert, Button, Checkbox, Group, NumberInput, SegmentedControl, Stack, Table, Text, TextInput } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import type { DuplicateCandidate, Gender, PatientDetail, PatientInput } from '@shared/patients'
import { istDate } from '@shared/dates'
import { call, ClinicError, errorMessage } from '../api'

interface Props {
  /** Editing an existing patient; leave out to register a new one. */
  patient?: PatientDetail
  initialName?: string
  onSaved(patient: PatientDetail): void
  onOpenExisting(id: number): void
  onCancel(): void
}

export function PatientForm({ patient, initialName, onSaved, onOpenExisting, onCancel }: Props) {
  const [form, setForm] = useState({
    fullName: patient?.fullName ?? initialName ?? '',
    gender: (patient?.gender ?? '') as Gender | '',
    knowsDob: patient ? patient.dob !== null : true,
    dob: patient?.dob ?? '',
    age: patient && patient.dob === null ? (patient.age ?? '') : ('' as number | ''),
    mobile: patient?.mobile ?? '',
    email: patient?.email ?? '',
    whatsappConsent: patient?.whatsappConsent ?? false
  })
  const [error, setError] = useState<string | null>(null)
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[] | null>(null)
  const [busy, setBusy] = useState(false)

  function input(): PatientInput {
    return {
      fullName: form.fullName,
      gender: form.gender as Gender,
      dob: form.knowsDob ? form.dob || null : null,
      age: form.knowsDob ? null : form.age === '' ? null : Number(form.age),
      mobile: form.mobile,
      email: form.email || null,
      whatsappConsent: form.whatsappConsent
    }
  }

  async function save(confirmedNotDuplicate: boolean) {
    setBusy(true)
    setError(null)
    try {
      const saved = patient ? await call('patients:update', patient.id, input()) : await call('patients:create', input(), confirmedNotDuplicate)
      onSaved(saved)
    } catch (e) {
      if (e instanceof ClinicError && e.code === 'DUPLICATE') setDuplicates(e.details as DuplicateCandidate[])
      else setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!form.gender) {
      setError('Choose a gender')
      return
    }
    void save(false)
  }

  if (duplicates) {
    return (
      <Stack gap="md">
        <Alert color="yellow" icon={<IconAlertTriangle />} title="This patient may already be registered">
          Check the list. If one of them is this patient, open that record instead of making a new one.
        </Alert>
        <Table striped verticalSpacing="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Patient</Table.Th>
              <Table.Th>Mobile</Table.Th>
              <Table.Th>Age</Table.Th>
              <Table.Th>Why</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {duplicates.map((d) => (
              <Table.Tr key={d.id}>
                <Table.Td>
                  <Text fw={600}>{d.fullName}</Text>
                  <Text size="sm" c="dimmed">
                    {d.patientCode}
                  </Text>
                </Table.Td>
                <Table.Td>{d.mobile}</Table.Td>
                <Table.Td>{d.age ?? '—'}</Table.Td>
                <Table.Td>{d.reasons.join(', ')}</Table.Td>
                <Table.Td>
                  <Button size="xs" variant="light" onClick={() => onOpenExisting(d.id)}>
                    Open
                  </Button>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="space-between">
          <Button variant="default" onClick={() => setDuplicates(null)}>
            Back to the form
          </Button>
          <Button loading={busy} onClick={() => void save(true)}>
            It’s a different person: register
          </Button>
        </Group>
      </Stack>
    )
  }

  return (
    <form onSubmit={submit}>
      <Stack gap="md">
        <TextInput
          label="Full name"
          value={form.fullName}
          onChange={(e) => setForm({ ...form, fullName: e.currentTarget.value })}
          required
          autoFocus
          maxLength={100}
        />
        <div>
          <Text size="sm" fw={500} mb={4}>
            Gender
          </Text>
          <SegmentedControl
            value={form.gender}
            onChange={(v) => setForm({ ...form, gender: v as Gender })}
            data={[
              { value: 'female', label: 'Female' },
              { value: 'male', label: 'Male' },
              { value: 'other', label: 'Other' }
            ]}
          />
        </div>
        <Group align="flex-end" gap="md">
          <SegmentedControl
            value={form.knowsDob ? 'dob' : 'age'}
            onChange={(v) => setForm({ ...form, knowsDob: v === 'dob' })}
            data={[
              { value: 'dob', label: 'Date of birth' },
              { value: 'age', label: 'Age only' }
            ]}
          />
          {form.knowsDob ? (
            <TextInput
              type="date"
              aria-label="Date of birth"
              value={form.dob}
              max={istDate(new Date())}
              onChange={(e) => setForm({ ...form, dob: e.currentTarget.value })}
              required
              w={200}
            />
          ) : (
            <NumberInput
              aria-label="Age in years"
              placeholder="Years"
              value={form.age}
              onChange={(v) => setForm({ ...form, age: v === '' ? '' : Number(v) })}
              min={0}
              max={130}
              allowDecimal={false}
              required
              w={120}
            />
          )}
        </Group>
        <TextInput
          label="Mobile number"
          description="10 digits. Family members may share one."
          value={form.mobile}
          onChange={(e) => setForm({ ...form, mobile: e.currentTarget.value })}
          required
          inputMode="tel"
          maxLength={20}
          w={340}
        />
        <TextInput
          type="email"
          label="Email (optional)"
          description="Printed on the invoice."
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.currentTarget.value })}
          maxLength={120}
          w={340}
        />
        <Checkbox
          checked={form.whatsappConsent}
          onChange={(e) => setForm({ ...form, whatsappConsent: e.currentTarget.checked })}
          label="Patient agrees to appointment messages on WhatsApp"
          description="Ask the patient. Messages never include medical details."
        />
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {patient ? 'Save changes' : 'Register patient'}
          </Button>
        </Group>
      </Stack>
    </form>
  )
}
