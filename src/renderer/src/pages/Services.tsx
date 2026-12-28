import { Fragment, useEffect, useState, type FormEvent } from 'react'
import { ActionIcon, Alert, Badge, Button, Card, Group, Modal, NumberInput, SegmentedControl, Stack, Switch, Table, Text, TextInput, UnstyledButton } from '@mantine/core'
import { IconChevronDown, IconChevronRight, IconPlus, IconSearch, IconTrash } from '@tabler/icons-react'
import type { ServiceItem } from '@shared/appointments'
import { call, errorMessage } from '../api'
import { formatRupees } from '../format'
import { PageHeader } from '../components/ui'

const gstText = (bp: number) => (bp ? `${bp / 100}%` : 'None')

function priceRange(s: ServiceItem): string {
  const prices = s.areas.map((a) => a.pricePaise)
  const [low, high] = [Math.min(...prices), Math.max(...prices)]
  return low === high ? formatRupees(low) : `${formatRupees(low)} – ${formatRupees(high)}`
}

export function Services() {
  const [services, setServices] = useState<ServiceItem[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<ServiceItem | 'new' | null>(null)
  useEffect(() => {
    call('services:list').then(setServices, (e) => setError(errorMessage(e)))
  }, [])
  const [openId, setOpenId] = useState<number | null>(null)
  const q = query.trim().toLowerCase()
  const shown = services.filter((s) => s.name.toLowerCase().includes(q) || s.hsn?.startsWith(q) || s.areas.some((a) => a.name.toLowerCase().includes(q) || a.hsn?.startsWith(q)))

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
              <Fragment key={s.id}>
              <Table.Tr
                opacity={s.active ? 1 : 0.5}
                style={s.areas.length ? { cursor: 'pointer' } : undefined}
                onClick={s.areas.length ? () => setOpenId(openId === s.id ? null : s.id) : undefined}
              >
                <Table.Td>
                  {s.areas.length > 0 ? (
                    // The row handles the click; the button makes it work from the keyboard too.
                    <UnstyledButton component="button" aria-expanded={openId === s.id} style={{ font: 'inherit' }}>
                      <Text span fw={600}>
                        {s.name}
                      </Text>{' '}
                      <Text span size="sm" c="dimmed">
                        {s.areas.length} prices{' '}
                        {openId === s.id ? <IconChevronDown size={16} style={{ verticalAlign: 'middle' }} /> : <IconChevronRight size={16} style={{ verticalAlign: 'middle' }} />}
                      </Text>
                    </UnstyledButton>
                  ) : (
                    <Text span fw={600}>
                      {s.name}
                    </Text>
                  )}{' '}
                  {!s.active && <Badge variant="light" color="gray">Not offered</Badge>}
                </Table.Td>
                <Table.Td>{s.category === 'consultation' ? 'Consultation' : 'Procedure'}</Table.Td>
                <Table.Td>{s.areas.some((a) => (a.hsn ?? s.hsn) !== s.hsn) ? 'Varies' : (s.hsn ?? '—')}</Table.Td>
                <Table.Td ta="right" className="nowrap">{s.areas.some((a) => (a.taxRateBp ?? s.taxRateBp) !== s.taxRateBp) ? 'Varies' : gstText(s.taxRateBp)}</Table.Td>
                <Table.Td ta="right" className="nowrap">{s.areas.length ? priceRange(s) : formatRupees(s.pricePaise)}{s.unit && ' each'}</Table.Td>
                <Table.Td ta="right">
                  <Button size="xs" variant="default" onClick={(e) => {
                      e.stopPropagation()
                      setEditing(s)
                    }}
                  >
                    Edit
                  </Button>
                </Table.Td>
              </Table.Tr>
              {openId === s.id &&
                s.areas.map((a) => (
                  <Table.Tr key={a.name} bg="gray.0">
                    <Table.Td colSpan={2} pl={48}>
                      {a.name}
                    </Table.Td>
                    <Table.Td>{a.hsn ?? s.hsn ?? '—'}</Table.Td>
                    <Table.Td ta="right">{gstText(a.taxRateBp ?? s.taxRateBp)}</Table.Td>
                    <Table.Td ta="right" className="nowrap">
                      {formatRupees(a.pricePaise)}
                      {a.unit && ' each'}
                    </Table.Td>
                    <Table.Td />
                  </Table.Tr>
                ))}
              </Fragment>
            ))}
          </Table.Tbody>
        </Table>
        {shown.length === 0 && (
          <Text c="dimmed" ta="center" py={48}>
            {q ? 'No service matches.' : 'No services yet. Add the first one.'}
          </Text>
        )}
      </Card>
      <Modal size="xl" opened={editing !== null} onClose={() => setEditing(null)} title={<Text fw={700}>{editing === 'new' ? 'Add service' : 'Edit service'}</Text>}>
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
    unit: service?.unit ?? '',
    price: (service ? service.pricePaise / 100 : '') as number | string,
    gst: (service ? service.taxRateBp / 100 : '') as number | string,
    areas: (service?.areas ?? []).map((a) => ({ name: a.name, price: (a.pricePaise / 100) as number | string, unit: a.unit, hsn: a.hsn ?? '', gst: (a.taxRateBp === undefined ? '' : a.taxRateBp / 100) as number | string })),
    active: !service || service.active
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const setArea = (index: number, patch: Partial<(typeof form.areas)[number]>) =>
    setForm({ ...form, areas: form.areas.map((a, i) => (i === index ? { ...a, ...patch } : a)) })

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
          unit: form.unit || null,
          pricePaise: Math.round(Number(form.price) * 100),
          taxRateBp: Math.round(Number(form.gst) * 100),
          active: form.active,
          areas: form.areas.map((a) => ({ name: a.name, pricePaise: Math.round(Number(a.price) * 100), unit: a.unit, hsn: a.hsn || undefined, taxRateBp: a.gst === '' ? undefined : Math.round(Number(a.gst) * 100) }))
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
          {form.areas.length === 0 && <NumberInput label="Price (GST included)" required prefix="₹" min={0} decimalScale={2} thousandSeparator="," value={form.price} onChange={(v) => setForm({ ...form, price: v })} />}
          <NumberInput label="GST" placeholder="0 if not taxed" required suffix="%" min={0} max={100} decimalScale={2} value={form.gst} onChange={(v) => setForm({ ...form, gst: v })} />
        </Group>
        <TextInput label="Charged per piece?" description="Type what is counted, e.g. lesions. Booking then asks how many and multiplies the price. Leave empty for a fixed price." maxLength={30} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.currentTarget.value })} />
        <Stack gap="xs">
          {form.areas.length > 0 && (
            <Text size="sm" fw={600}>
              Types or areas, with prices (GST included)
              <Text span size="xs" c="dimmed" display="block">
                Fill in the HSN/SAC and GST only where they differ from the service’s own.
              </Text>
            </Text>
          )}
          {form.areas.map((a, i) => (
            <Group key={i} gap="xs" wrap="nowrap">
              <TextInput aria-label={`Type or area ${i + 1}`} placeholder="e.g. Upper lip" required maxLength={60} style={{ flex: 1 }} value={a.name} onChange={(e) => setArea(i, { name: e.currentTarget.value })} />
              <NumberInput aria-label={`Price ${i + 1}`} required w={130} prefix="₹" min={0} decimalScale={2} thousandSeparator="," value={a.price} onChange={(v) => setArea(i, { price: v })} />
              <TextInput aria-label={`HSN/SAC ${i + 1}`} placeholder={form.hsn || 'HSN/SAC'} w={100} inputMode="numeric" maxLength={8} value={a.hsn} onChange={(e) => setArea(i, { hsn: e.currentTarget.value })} />
              <NumberInput aria-label={`GST ${i + 1}`} placeholder={form.gst === '' ? 'GST' : `${form.gst}%`} w={90} suffix="%" min={0} max={100} decimalScale={2} value={a.gst} onChange={(v) => setArea(i, { gst: v })} />
              <ActionIcon variant="subtle" color="gray" aria-label={`Remove ${i + 1}`} onClick={() => setForm({ ...form, areas: form.areas.filter((_, x) => x !== i) })}>
                <IconTrash size={16} />
              </ActionIcon>
            </Group>
          ))}
          <Button variant="subtle" size="xs" style={{ alignSelf: 'flex-start' }} leftSection={<IconPlus size={14} />} onClick={() => setForm({ ...form, areas: [...form.areas, { name: '', price: '', unit: undefined, hsn: '', gst: '' }] })}>
            {form.areas.length ? 'Add another' : 'Price by type or area'}
          </Button>
        </Stack>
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
