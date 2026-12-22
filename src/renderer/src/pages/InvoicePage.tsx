import { useEffect, useState } from 'react'
import { Alert, Button, Card, Group, Loader, Modal, Stack, Text, Textarea } from '@mantine/core'
import { IconCash, IconPrinter, IconReceiptRefund, IconX } from '@tabler/icons-react'
import { useNavigate, useParams } from 'react-router-dom'
import type { InvoiceDetail } from '@shared/billing'
import { call, errorMessage } from '../api'
import { useAuth } from '../auth'
import { formatRupees } from '../format'
import { InvoiceSheet } from '../components/InvoiceSheet'
import { PaymentFields, paymentDraft, toPayment } from '../components/PaymentFields'
import { InvoiceBadge, PageHeader } from '../components/ui'

type Action = 'pay' | 'refund' | 'cancel'

export function InvoicePage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [action, setAction] = useState<Action | null>(null)

  useEffect(() => {
    call('billing:get', Number(id)).then(setInvoice, (e) => setError(errorMessage(e)))
  }, [id])

  if (error) return <Alert color="red">{error}</Alert>
  if (!invoice) return <Loader />
  const issued = invoice.status === 'issued'
  const isAdmin = user.role === 'admin'

  return (
    <Stack gap="lg">
      <div className="no-print">
        <PageHeader
          crumbs={[{ label: 'Billing', to: '/billing' }, { label: invoice.invoiceNo }]}
          title={
            <Group gap="sm">
              Invoice {invoice.invoiceNo} <InvoiceBadge invoice={invoice} />
            </Group>
          }
          actions={
            <>
              <Button variant="default" onClick={() => navigate(`/appointments/${invoice.appointmentId}`)}>
                Open visit
              </Button>
              {isAdmin && issued && invoice.paidPaise > 0 && (
                <Button variant="default" leftSection={<IconReceiptRefund size={18} />} onClick={() => setAction('refund')}>
                  Refund
                </Button>
              )}
              {isAdmin && issued && invoice.paidPaise === 0 && (
                <Button variant="subtle" color="red" leftSection={<IconX size={18} />} onClick={() => setAction('cancel')}>
                  Cancel invoice
                </Button>
              )}
              {issued && invoice.outstandingPaise > 0 && (
                <Button variant="light" leftSection={<IconCash size={18} />} onClick={() => setAction('pay')}>
                  Take payment
                </Button>
              )}
              <Button leftSection={<IconPrinter size={18} />} onClick={() => window.print()}>
                Print
              </Button>
            </>
          }
        />
      </div>
      <Card className="invoice-card">
        <InvoiceSheet invoice={invoice} />
      </Card>
      {action && (
        <ActionDialog
          key={action}
          action={action}
          invoice={invoice}
          onClose={() => setAction(null)}
          onDone={(v) => {
            setInvoice(v)
            setAction(null)
          }}
        />
      )}
    </Stack>
  )
}

const TITLE: Record<Action, string> = { pay: 'Take payment', refund: 'Refund', cancel: 'Cancel invoice' }

function ActionDialog({ action, invoice, onClose, onDone }: { action: Action; invoice: InvoiceDetail; onClose(): void; onDone(v: InvoiceDetail): void }) {
  const [draft, setDraft] = useState(() => paymentDraft(action === 'refund' ? invoice.paidPaise : invoice.outstandingPaise))
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const payment = toPayment(draft)
  const ready = (action === 'cancel' || payment !== null) && (action === 'pay' || reason.trim() !== '')

  async function save() {
    setSaving(true)
    setError(null)
    try {
      if (action === 'cancel') onDone(await call('billing:cancel', invoice.id, reason))
      else if (payment) onDone(action === 'pay' ? await call('billing:pay', invoice.id, payment) : await call('billing:refund', invoice.id, { ...payment, note: reason }))
    } catch (e) {
      setError(errorMessage(e))
      setSaving(false)
    }
  }

  return (
    <Modal opened onClose={onClose} title={<Text fw={700}>{TITLE[action]}: {invoice.invoiceNo}</Text>}>
      <Stack>
        {action === 'cancel' ? (
          <Text size="sm">The invoice stays on record as cancelled and its number isn’t used again. The visit can then be corrected and billed with a new invoice.</Text>
        ) : (
          <>
            <Text size="sm">{action === 'pay' ? `Left to pay: ${formatRupees(invoice.outstandingPaise)}` : `Paid so far: ${formatRupees(invoice.paidPaise)}. This only records the refund; hand the money back yourself.`}</Text>
            <PaymentFields value={draft} onChange={setDraft} label={action === 'pay' ? 'Amount received' : 'Amount refunded'} />
          </>
        )}
        {action !== 'pay' && <Textarea label="Reason" withAsterisk maxLength={200} value={reason} onChange={(e) => setReason(e.currentTarget.value)} />}
        {error && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Close
          </Button>
          <Button color={action === 'pay' ? undefined : 'red'} disabled={!ready} loading={saving} onClick={() => void save()}>
            {action === 'pay' ? 'Save payment' : action === 'refund' ? 'Record refund' : 'Cancel invoice'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
