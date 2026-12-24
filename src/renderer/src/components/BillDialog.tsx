import { useState } from 'react'
import { Alert, Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useNavigate } from 'react-router-dom'
import type { DayAppointment } from '@shared/appointments'
import { call, errorMessage } from '../api'
import { formatRupees } from '../format'
import { PaymentFields, paymentDraft, toPayment } from './PaymentFields'

/** Makes the invoice for a visit and takes the payment in one step. */
export function BillDialog({ visit, onClose }: { visit: DayAppointment; onClose(): void }) {
  const navigate = useNavigate()
  // Bills are rounded to the rupee, so offer the rounded amount.
  const total = Math.round(visit.totalPaise / 100) * 100
  const [draft, setDraft] = useState(() => paymentDraft(total))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const payment = toPayment(draft)
  async function save() {
    setSaving(true)
    setError(null)
    try {
      const invoice = await call('billing:issue', visit.id, payment)
      navigate(`/billing/${invoice.id}`)
    } catch (e) {
      setError(errorMessage(e))
      setSaving(false)
    }
  }
  return (
    <Modal opened onClose={onClose} title={<Text fw={700}>Bill {visit.patient.fullName}</Text>}>
      <Stack>
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Text size="sm">{visit.services}</Text>
          <Text fw={800} fz="xl">
            {formatRupees(total)}
          </Text>
        </Group>
        <PaymentFields value={draft} onChange={setDraft} />
        <Text size="sm" c="dimmed">
          {payment ? 'An invoice can’t be edited after this. Check the services first.' : 'No payment now: the invoice will show the full amount as balance.'}
        </Text>
        {visit.status === 'booked' && <Text size="sm">This also checks the patient in.</Text>}
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Close
          </Button>
          <Button loading={saving} onClick={() => void save()}>
            Make invoice
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
