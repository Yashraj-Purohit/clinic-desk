import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Badge, Button, Card, Group, Modal, NumberInput, SegmentedControl, Stack, Switch, Table, Text, TextInput } from '@mantine/core'
import { IconPlus, IconSearch } from '@tabler/icons-react'
import type { ServiceItem } from '@shared/appointments'
import { call, errorMessage } from '../api'
import { formatRupees } from '../format'
import { PageHeader } from '../components/ui'

/** Never priced yet; without a SAC number its GST is unknown too, so it must not read as “None”. */
const needsPrice = (s: ServiceItem) => !s.active && s.pricePaise === 0
const needsGst = (s: ServiceItem) => needsPrice(s) && !s.hsn

export function Services() {
  const [services, setServices] = useState<ServiceItem[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<ServiceItem | 'new' | null>(null)
  useEffect(() => {
    call('services:list').then(setServices, (e) => setError(errorMessage(e)))
  }, [])
  const q = query.trim().toLowerCase()
  const shown = services.filter((s) => s.name.toLowerCase().includes(q) || s.hsn?.startsWith(q))

  return (
    <Stack gap="xl">
      <PageHeader
        crumbs={[{ label: 'Admin' }, { label: 'Services & prices' }]}
        title="Services & prices"
        subtitle="Prices include GST. Changes apply to new bookings; booked visits and invoices keep their price."
        actions={
          <Button leftSection={<IconPlus size={18} />} onClick={() => setEditing('new')}>
            Add service
          </Button>
        }
      />
      {error && <Alert color="red">{error}</Alert>}
      <Card>
        <TextInput aria-label="Search services" placeholder="Name or HSN/SAC number" leftSection={<IconSearch size={16} />} w={320} mb="sm" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
        <Table highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Service</Table.Th>
              <Table.Th>Type</Table.Th>
              <Table.Th>HSN/SAC</Table.Th>
              <Table.Th ta="right">GST</Table.Th>
              <Table.Th ta="right">Price</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shown.map((s) => (
              <Table.Tr key={s.id} opacity={s.active || needsPrice(s) ? 1 : 0.5}>
                <Table.Td>
                  <Text span fw={600}>
                    {s.name}
                  </Text>{' '}
                  {!s.active && <Badge variant="light" color={needsPrice(s) ? 'orange' : 'gray'}>{needsPrice(s) ? 'Needs price' : 'Not offered'}</Badge>}
                </Table.Td>
                <Table.Td>{s.category === 'consultation' ? 'Consultation' : 'Procedure'}</Table.Td>
                <Table.Td>{s.hsn ?? '—'}</Table.Td>
                <Table.Td ta="right" className="nowrap">{needsGst(s) ? 'Not set' : s.taxRateBp ? `${s.taxRateBp / 100}%` : 'None'}</Table.Td>
                <Table.Td ta="right" className="nowrap">{needsPrice(s) ? 'Not set' : formatRupees(s.pricePaise)}</Table.Td>
                <Table.Td ta="right">
                  <Button size="xs" variant="default" onClick={() => setEditing(s)}>
                    Edit
                  </Button>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        {shown.length === 0 && (
          <Text c="dimmed" ta="center" py={48}>
            {q ? 'No service matches.' : 'No services yet. Add the first one.'}
          </Text>
        )}
      </Card>
      <Modal opened={editing !== null} onClose={() => setEditing(null)} title={<Text fw={700}>{editing === 'new' ? 'Add service' : 'Edit service'}</Text>}>
        {editing !== null && (
          <ServiceForm
            service={editing === 'new' ? null : editing}
            onSaved={(list) => {
              setServices(list)
              setEditing(null)
            }}
          />
        )}
      </Modal>
    </Stack>
  )
}

function ServiceForm({ service, onSaved }: { service: ServiceItem | null; onSaved(list: ServiceItem[]): void }) {
  const [form, setForm] = useState({
    name: service?.name ?? '',
    category: service?.category ?? ('procedure' as ServiceItem['category']),
    hsn: service?.hsn ?? '',
    price: (service && !needsPrice(service) ? service.pricePaise / 100 : '') as number | string,
    gst: (service && !needsGst(service) ? service.taxRateBp / 100 : '') as number | string,
    active: !service || service.active || needsPrice(service)
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onSaved(
        await call('services:save', service?.id ?? null, {
          name: form.name,
          category: form.category,
          hsn: form.hsn || null,
          pricePaise: Math.round(Number(form.price) * 100),
          taxRateBp: Math.round(Number(form.gst) * 100),
          active: form.active
        })
      )
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)}>
      <Stack>
        <TextInput label="Name" required autoFocus maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.currentTarget.value })} />
        <SegmentedControl
          aria-label="Type"
          value={form.category}
          onChange={(v) => setForm({ ...form, category: v as ServiceItem['category'] })}
          data={[
            { value: 'consultation', label: 'Consultation' },
            { value: 'procedure', label: 'Procedure' }
          ]}
        />
        <TextInput label="HSN/SAC number" description="Added to every visit and invoice with this service" inputMode="numeric" maxLength={8} value={form.hsn} onChange={(e) => setForm({ ...form, hsn: e.currentTarget.value })} />
        <Group grow align="flex-start">
          <NumberInput label="Price (GST included)" required prefix="₹" min={0} decimalScale={2} thousandSeparator="," value={form.price} onChange={(v) => setForm({ ...form, price: v })} />
          <NumberInput label="GST" placeholder="0 if not taxed" required suffix="%" min={0} max={100} decimalScale={2} value={form.gst} onChange={(v) => setForm({ ...form, gst: v })} />
        </Group>
        {service && <Switch label="Offered (shows when booking)" checked={form.active} onChange={(e) => setForm({ ...form, active: e.currentTarget.checked })} />}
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
