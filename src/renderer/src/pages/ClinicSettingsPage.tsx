import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Card, FileButton, Group, Loader, NumberInput, SimpleGrid, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconCheck } from '@tabler/icons-react'
import type { ClinicSettings } from '@shared/billing'
import { call, errorMessage } from '../api'
import { PageHeader } from '../components/ui'

export function ClinicSettingsPage() {
  const [form, setForm] = useState<ClinicSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    call('settings:clinic').then(setForm, (e) => setError(errorMessage(e)))
  }, [])

  if (!form) return error ? <Alert color="red">{error}</Alert> : <Loader />
  const set = (patch: Partial<ClinicSettings>) => {
    setSaved(false)
    setForm({ ...form, ...patch })
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    setBusy(true)
    setError(null)
    try {
      setForm(await call('settings:saveClinic', form))
      setSaved(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  function pickLogo(file: File | null) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => set({ logo: String(reader.result) })
    reader.onerror = () => setError('Could not read that picture')
    reader.readAsDataURL(file)
  }

  return (
    <form onSubmit={(e) => void save(e)}>
      <Stack gap="lg">
        <PageHeader crumbs={[{ label: 'Admin' }, { label: 'Settings' }]} title="Settings" subtitle="These details are printed at the top of every new invoice" />
        <SimpleGrid cols={2}>
          <Card>
            <Stack>
              <Title order={4}>Clinic</Title>
              <TextInput label="Clinic name" required maxLength={80} value={form.clinicName} onChange={(e) => set({ clinicName: e.currentTarget.value })} />
              <Textarea label="Address" description="One line per row, as it should print (up to 5)" required autosize minRows={4} value={form.addressLines.join('\n')} onChange={(e) => set({ addressLines: e.currentTarget.value.split('\n') })} />
              <TextInput label="GSTIN" description="15 characters" maxLength={15} value={form.gstin ?? ''} onChange={(e) => set({ gstin: e.currentTarget.value.toUpperCase() })} />
              <div>
                <Text size="sm" fw={500}>
                  Logo
                </Text>
                <Text size="xs" c="dimmed" mb="xs">
                  PNG or JPG, under 1 MB
                </Text>
                {form.logo && <img src={form.logo} alt="Clinic logo" style={{ maxHeight: 70, maxWidth: 260, display: 'block', marginBottom: 8 }} />}
                <Group gap="xs">
                  <FileButton accept="image/png,image/jpeg" onChange={pickLogo}>
                    {(props) => (
                      <Button {...props} variant="default" size="xs">
                        Choose picture
                      </Button>
                    )}
                  </FileButton>
                  {form.logo && (
                    <Button variant="subtle" color="red" size="xs" onClick={() => set({ logo: null })}>
                      Remove
                    </Button>
                  )}
                </Group>
              </div>
            </Stack>
          </Card>
          <Stack>
            <Card>
              <Stack>
                <Title order={4}>Doctor</Title>
                <TextInput label="Name" required maxLength={80} value={form.doctorName} onChange={(e) => set({ doctorName: e.currentTarget.value })} />
                <TextInput label="Qualifications" maxLength={80} value={form.qualifications ?? ''} onChange={(e) => set({ qualifications: e.currentTarget.value })} />
                <TextInput label="TSMC registration number" maxLength={40} value={form.registrationNo ?? ''} onChange={(e) => set({ registrationNo: e.currentTarget.value })} />
                <TextInput label="Mobile" maxLength={20} value={form.doctorPhone ?? ''} onChange={(e) => set({ doctorPhone: e.currentTarget.value })} />
              </Stack>
            </Card>
            <Card>
              <NumberInput
                label="First invoice number"
                description={form.numberingStarted ? 'Invoices have started, so this can’t change.' : 'To carry on from old invoices: if the last one was INV12, enter 13.'}
                prefix="INV"
                min={1}
                allowDecimal={false}
                disabled={form.numberingStarted}
                value={form.firstInvoiceNo}
                onChange={(v) => set({ firstInvoiceNo: Number(v) || 1 })}
              />
            </Card>
          </Stack>
        </SimpleGrid>
        {error && <Alert color="red">{error}</Alert>}
        {saved && (
          <Alert color="emerald" icon={<IconCheck size={18} />}>
            Saved.
          </Alert>
        )}
        <Group justify="flex-end">
          <Button type="submit" loading={busy}>
            Save
          </Button>
        </Group>
      </Stack>
    </form>
  )
}
