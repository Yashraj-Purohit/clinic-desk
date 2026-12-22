import { Group, NumberInput, SegmentedControl, Stack, Text, TextInput } from '@mantine/core'
import { METHOD_LABEL, type PaymentInput, type PaymentMethod } from '@shared/billing'

export interface PaymentDraft {
  rupees: number | ''
  method: PaymentMethod
  reference: string
}

export const paymentDraft = (paise: number): PaymentDraft => ({ rupees: paise / 100, method: 'cash', reference: '' })

/** Null when no money is taken now. */
export function toPayment(d: PaymentDraft): PaymentInput | null {
  const amountPaise = Math.round(Number(d.rupees || 0) * 100)
  return amountPaise > 0 ? { amountPaise, method: d.method, reference: d.reference || null } : null
}

export function PaymentFields({ value, onChange, label = 'Amount received' }: { value: PaymentDraft; onChange(d: PaymentDraft): void; label?: string }) {
  return (
    <Stack gap="sm">
      <div>
        <Text size="sm" fw={500} mb={4}>
          Mode of payment
        </Text>
        <SegmentedControl
          fullWidth
          aria-label="Mode of payment"
          value={value.method}
          onChange={(m) => onChange({ ...value, method: m as PaymentMethod })}
          data={Object.entries(METHOD_LABEL).map(([v, l]) => ({ value: v, label: l }))}
        />
      </div>
      <Group grow align="flex-start">
        <NumberInput label={label} prefix="₹" min={0} decimalScale={2} thousandSeparator="," value={value.rupees} onChange={(v) => onChange({ ...value, rupees: v === '' ? '' : Number(v) })} />
        {value.method !== 'cash' && (
          <TextInput label="Reference (optional)" placeholder="UPI or card slip number" maxLength={60} value={value.reference} onChange={(e) => onChange({ ...value, reference: e.currentTarget.value })} />
        )}
      </Group>
    </Stack>
  )
}
