import { ActionIcon, Button, Group, NumberInput, SegmentedControl, Select, Stack, Table, Text, TextInput } from '@mantine/core'
import { IconPlus, IconTrash } from '@tabler/icons-react'
import type { BillingRules, ServiceOption, VisitLineInput } from '@shared/appointments'
import { computeLine } from '@shared/gst'
import { formatRupees } from '../format'

/** A line being edited: amounts as typed (rupees and percent), turned into paise on save. */
export interface DraftLine {
  key: number
  serviceId: string | null
  area: string | null
  qty: number
  discountMode: 'none' | 'pct' | 'flat'
  discountValue: number
  name: string
  hsn: string
  priceRupees: number
  gstPercent: number
}

let nextKey = 1
export function emptyLine(serviceId: number | null = null): DraftLine {
  return { key: nextKey++, serviceId: serviceId ? String(serviceId) : null, area: null, qty: 1, discountMode: 'none', discountValue: 0, name: '', hsn: '', priceRupees: 0, gstPercent: 0 }
}

export function draftFromLine(l: { serviceId: number | null; area: string | null; qty: number; discountType: 'pct' | 'flat' | null; discountValue: number | null; name: string; hsn: string | null; unitPricePaise: number; taxRateBp: number }): DraftLine {
  return {
    key: nextKey++,
    serviceId: l.serviceId ? String(l.serviceId) : null,
    area: l.area,
    qty: l.qty,
    discountMode: l.discountType ?? 'none',
    discountValue: l.discountType === 'pct' ? (l.discountValue ?? 0) / 100 : (l.discountValue ?? 0) / 100,
    name: l.name,
    hsn: l.hsn ?? '',
    priceRupees: l.unitPricePaise / 100,
    gstPercent: l.taxRateBp / 100
  }
}

const toPaise = (rupees: number) => Math.round((Number(rupees) || 0) * 100)

export function toLineInputs(lines: DraftLine[]): VisitLineInput[] {
  return lines
    .filter((l) => l.serviceId)
    .map((l) => ({
      serviceId: Number(l.serviceId),
      area: l.area,
      qty: l.qty,
      discount:
        l.discountMode === 'pct' ? { type: 'pct', bp: Math.round(l.discountValue * 100) } : l.discountMode === 'flat' ? { type: 'flat', paise: toPaise(l.discountValue) } : null,
      name: l.name,
      pricePaise: toPaise(l.priceRupees),
      hsn: l.hsn || null,
      taxRateBp: Math.round(l.gstPercent * 100)
    }))
}

const areaOf = (line: DraftLine, service: ServiceOption) => service.areas.find((a) => a.name === line.area)

/** True while a service priced by area has no area chosen. */
export function areaMissing(lines: DraftLine[], services: ServiceOption[]): boolean {
  return lines.some((l) => {
    const s = services.find((x) => String(x.id) === l.serviceId)
    return !!s?.areas.length && !areaOf(l, s)
  })
}

/** Preview amounts for a line, or an error message. The main process recalculates on save. */
function preview(line: DraftLine, service: ServiceOption | undefined, rules: BillingRules): { total: number; discount: number; tax: number } | string | null {
  if (!service) return null
  const area = areaOf(line, service)
  if (service.areas.length && !area) return null
  try {
    const price = service.isOther ? toPaise(line.priceRupees) : (area?.pricePaise ?? service.pricePaise)
    const discount =
      line.discountMode === 'pct' ? { type: 'pct' as const, bp: Math.round(line.discountValue * 100) } : line.discountMode === 'flat' ? { type: 'flat' as const, paise: toPaise(line.discountValue) } : null
    const a = computeLine({ unitPricePaise: price, qty: line.qty || 1, discount, taxRateBp: service.isOther ? Math.round(line.gstPercent * 100) : (area?.taxRateBp ?? service.taxRateBp) })
    if (rules.maxDiscountBp !== null && a.discountPaise * 10000 > a.grossPaise * rules.maxDiscountBp) {
      return `Reception can give up to ${rules.maxDiscountBp / 100}% off`
    }
    return { total: a.totalPaise, discount: a.discountPaise, tax: a.taxPaise }
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

export function VisitLinesEditor({
  lines,
  onChange,
  services,
  rules
}: {
  lines: DraftLine[]
  onChange(lines: DraftLine[]): void
  services: ServiceOption[]
  rules: BillingRules
}) {
  const byId = new Map(services.map((s) => [String(s.id), s]))
  const choices = (['consultation', 'procedure'] as const).map((category) => ({
    group: category === 'consultation' ? 'Consultations' : 'Procedures',
    items: services
      .filter((s) => s.category === category && (rules.otherAllowed || !s.isOther))
      .map((s) => ({ value: String(s.id), label: s.isOther ? `Other ${category}…` : `${s.name} · ${s.areas.length ? 'from ' : ''}${formatRupees(s.pricePaise)}${s.unit ? ' each' : ''}` }))
  }))
  const set = (key: number, patch: Partial<DraftLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  let grand = 0
  const rows = lines.map((line) => {
    const svc = line.serviceId ? byId.get(line.serviceId) : undefined
    const area = svc && areaOf(line, svc)
    const unit = area?.unit ?? svc?.unit
    const hsn = area?.hsn ?? svc?.hsn
    const p = preview(line, svc, rules)
    if (p && typeof p !== 'string') grand += p.total
    return (
      <Table.Tr key={line.key} style={{ verticalAlign: 'top' }}>
        <Table.Td>
          <Stack gap={6}>
            <Select
              aria-label="Service"
              placeholder="Choose a service"
              data={choices}
              value={line.serviceId}
              onChange={(v) => set(line.key, { serviceId: v, area: null, qty: 1 })}
              searchable
              nothingFoundMessage="No service by that name"
              maxDropdownHeight={320}
            />
            {svc && svc.areas.length > 0 && (
              <Select
                aria-label="Type or area"
                placeholder="Choose the type or area"
                data={svc.areas.map((a) => ({ value: a.name, label: `${a.name} · ${formatRupees(a.pricePaise)}${a.unit ? ' each' : ''}` }))}
                value={areaOf(line, svc)?.name ?? null}
                onChange={(v) => set(line.key, { area: v, qty: 1 })}
                allowDeselect={false}
                maxDropdownHeight={400}
              />
            )}
            {unit && <NumberInput label={`Number of ${unit}`} min={1} max={999} allowDecimal={false} value={line.qty} onChange={(v) => set(line.key, { qty: Number(v) || 1 })} />}
            {svc && !svc.isOther && (!svc.areas.length || area) && (
              <Text size="xs" c="dimmed">
                {hsn ? `HSN/SAC ${hsn}` : 'No HSN/SAC number yet. The administrator can add it in Services & prices.'}
              </Text>
            )}
            {svc?.isOther && (
              <>
                <TextInput label="Name of the service" size="xs" maxLength={80} value={line.name} onChange={(e) => set(line.key, { name: e.currentTarget.value })} />
                <Group gap="xs" grow>
                  <TextInput label="HSN/SAC number" size="xs" inputMode="numeric" maxLength={8} value={line.hsn} onChange={(e) => set(line.key, { hsn: e.currentTarget.value })} />
                  <NumberInput label="Price incl. GST" size="xs" prefix="₹" min={0} decimalScale={2} thousandSeparator="," value={line.priceRupees} onChange={(v) => set(line.key, { priceRupees: Number(v) || 0 })} />
                  <NumberInput label="GST" size="xs" suffix="%" min={0} max={100} decimalScale={2} value={line.gstPercent} onChange={(v) => set(line.key, { gstPercent: Number(v) || 0 })} />
                </Group>
              </>
            )}
          </Stack>
        </Table.Td>
        <Table.Td w={84}>
          {unit ? (
            <Text pt={8} ta="center">
              {line.qty}
            </Text>
          ) : (
            <NumberInput aria-label="Quantity" min={1} max={999} allowDecimal={false} value={line.qty} onChange={(v) => set(line.key, { qty: Number(v) || 1 })} />
          )}
        </Table.Td>
        <Table.Td w={230}>
          <Group gap={6} wrap="nowrap">
            <SegmentedControl
              size="xs"
              aria-label="Discount type"
              value={line.discountMode}
              onChange={(v) => set(line.key, { discountMode: v as DraftLine['discountMode'], discountValue: 0 })}
              data={[
                { value: 'none', label: 'None' },
                { value: 'pct', label: '%' },
                { value: 'flat', label: '₹' }
              ]}
            />
            {line.discountMode !== 'none' && (
              <NumberInput
                aria-label="Discount"
                w={90}
                min={0}
                max={line.discountMode === 'pct' ? 100 : undefined}
                decimalScale={2}
                value={line.discountValue}
                onChange={(v) => set(line.key, { discountValue: Number(v) || 0 })}
              />
            )}
          </Group>
        </Table.Td>
        <Table.Td w={140} ta="right">
          {typeof p === 'string' ? (
            <Text size="xs" c="red">
              {p}
            </Text>
          ) : p ? (
            <>
              <Text fw={600}>{formatRupees(p.total)}</Text>
              {(p.discount > 0 || p.tax > 0) && (
                <Text size="xs" c="dimmed">
                  {p.discount > 0 && `−${formatRupees(p.discount)}`}
                  {p.discount > 0 && p.tax > 0 && ' · '}
                  {p.tax > 0 && `incl. GST ${formatRupees(p.tax)}`}
                </Text>
              )}
            </>
          ) : (
            '—'
          )}
        </Table.Td>
        <Table.Td w={44}>
          <ActionIcon variant="subtle" color="gray" aria-label="Remove service" onClick={() => onChange(lines.filter((l) => l.key !== line.key))} disabled={lines.length === 1}>
            <IconTrash size={16} />
          </ActionIcon>
        </Table.Td>
      </Table.Tr>
    )
  })

  return (
    <Stack gap="xs">
      <Table verticalSpacing="xs" withRowBorders={false}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Service</Table.Th>
            <Table.Th>Qty</Table.Th>
            <Table.Th>Discount</Table.Th>
            <Table.Th ta="right">Amount</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>{rows}</Table.Tbody>
      </Table>
      <Group justify="space-between">
        <Button variant="subtle" size="xs" leftSection={<IconPlus size={14} />} onClick={() => onChange([...lines, emptyLine()])}>
          Add another service
        </Button>
        <Text fw={700}>Estimated total {formatRupees(grand)}</Text>
      </Group>
    </Stack>
  )
}
