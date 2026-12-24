import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, Group, Loader, Stack, Table, Tabs, Text, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { DatePickerInput } from '@mantine/dates'
import { IconSearch } from '@tabler/icons-react'
import { useNavigate } from 'react-router-dom'
import type { DayAppointment } from '@shared/appointments'
import type { InvoiceSummary } from '@shared/billing'
import { istDate } from '@shared/dates'
import { call, errorMessage } from '../api'
import { formatDate, formatDateTime, formatRupees, formatTime } from '../format'
import { BillDialog } from '../components/BillDialog'
import { InvoiceBadge, PageHeader } from '../components/ui'

export function Billing() {
  const navigate = useNavigate()
  const [unbilled, setUnbilled] = useState<DayAppointment[] | null>(null)
  const [invoices, setInvoices] = useState<InvoiceSummary[] | null>(null)
  const [date, setDate] = useState(istDate(new Date()))
  const [query, setQuery] = useState('')
  const [debounced] = useDebouncedValue(query, 200)
  const [billing, setBilling] = useState<DayAppointment | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    call('billing:unbilled').then(setUnbilled, (e) => setError(errorMessage(e)))
  }, [])
  useEffect(() => {
    let live = true
    call('billing:list', date, debounced).then(
      (r) => live && setInvoices(r),
      (e) => live && setError(errorMessage(e))
    )
    return () => {
      live = false
    }
  }, [date, debounced])

  if (error) return <Alert color="red">{error}</Alert>
  if (!unbilled || !invoices) return <Loader />

  return (
    <Stack gap="xl">
      <PageHeader title="Billing" subtitle="Bill completed visits, take payments and print invoices" />
      <Card padding={0}>
        <Tabs defaultValue="unbilled" px="md" pt="xs" pb="md">
          <Tabs.List>
            <Tabs.Tab value="unbilled" fw={600} rightSection={<Badge variant="light" color="gray" size="sm">{unbilled.length}</Badge>}>
              To bill
            </Tabs.Tab>
            <Tabs.Tab value="invoices" fw={600}>
              Invoices
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="unbilled">
            {unbilled.length === 0 ? (
              <Text c="dimmed" ta="center" py={48}>
                Every completed visit has been billed.
              </Text>
            ) : (
              <Table.ScrollContainer minWidth={1000} type="native" className="sticky-actions">
              <Table horizontalSpacing="xs" layout="fixed">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th w={105}>Visit</Table.Th>
                    <Table.Th>Patient</Table.Th>
                    <Table.Th>Services</Table.Th>
                    <Table.Th w={112} ta="right">Base price</Table.Th>
                    <Table.Th w={105} ta="right">Discount</Table.Th>
                    <Table.Th w={112} ta="right">After discount</Table.Th>
                    <Table.Th w={120} ta="right">GST</Table.Th>
                    <Table.Th w={118} ta="right">Total</Table.Th>
                    <Table.Th w={110} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {unbilled.map((a) => (
                    <Table.Tr key={a.id}>
                      <Table.Td style={{ whiteSpace: 'nowrap' }}>
                        {formatDate(a.startsAt)}
                        <Text size="xs" c="dimmed">
                          {formatTime(a.startsAt)}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text fw={600}>{a.patient.fullName}</Text>
                        <Text size="xs" c="dimmed">
                          {a.patient.patientCode}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" lineClamp={4} title={a.services}>
                          {a.services}
                        </Text>
                      </Table.Td>
                      <Table.Td ta="right">{formatRupees(a.taxablePaise + a.discountExTaxPaise)}</Table.Td>
                      <Table.Td ta="right">{a.discountExTaxPaise ? <span style={{ whiteSpace: 'nowrap' }}>−{formatRupees(a.discountExTaxPaise)}</span> : '—'}</Table.Td>
                      <Table.Td ta="right">{formatRupees(a.taxablePaise)}</Table.Td>
                      <Table.Td ta="right">
                        {a.taxPaise ? formatRupees(a.taxPaise) : '—'}
                        {a.taxPaise > 0 && (
                          <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                            CGST {formatRupees(a.taxPaise / 2)}
                            <br />
                            SGST {formatRupees(a.taxPaise / 2)}
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td ta="right" fw={700}>
                        {formatRupees(a.totalPaise)}
                      </Table.Td>
                      <Table.Td ta="right">
                        <Stack gap={6}>
                          <Button size="xs" onClick={() => setBilling(a)}>
                            Bill
                          </Button>
                          <Button size="xs" px={6} variant="default" onClick={() => navigate(`/appointments/${a.id}`)}>
                            Open visit
                          </Button>
                        </Stack>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
              </Table.ScrollContainer>
            )}
          </Tabs.Panel>
          <Tabs.Panel value="invoices" pt="md">
            <Group mb="sm">
              <DatePickerInput aria-label="Invoice date" value={date} onChange={(d) => d && setDate(d)} valueFormat="D MMM YYYY" w={150} disabled={Boolean(query)} firstDayOfWeek={1} />
              <TextInput
                aria-label="Search invoices"
                placeholder="Invoice number, patient name or ID (any date)"
                leftSection={<IconSearch size={16} />}
                w={440}
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
              />
            </Group>
            {invoices.length === 0 ? (
              <Text c="dimmed" ta="center" py={48}>
                {query ? 'No invoice matches.' : 'No invoices on this day.'}
              </Text>
            ) : (
              <Table highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Invoice</Table.Th>
                    <Table.Th>Date</Table.Th>
                    <Table.Th>Patient</Table.Th>
                    <Table.Th>Status</Table.Th>
                    <Table.Th ta="right">Total</Table.Th>
                    <Table.Th ta="right">Paid</Table.Th>
                    <Table.Th />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {invoices.map((v) => (
                    <Table.Tr key={v.id}>
                      <Table.Td fw={600}>{v.invoiceNo}</Table.Td>
                      <Table.Td>{formatDateTime(v.issuedAt)}</Table.Td>
                      <Table.Td>
                        {v.patientName}{' '}
                        <Text span size="xs" c="dimmed">
                          {v.patientCode}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <InvoiceBadge invoice={v} />
                      </Table.Td>
                      <Table.Td ta="right">{formatRupees(v.totalPaise)}</Table.Td>
                      <Table.Td ta="right">{formatRupees(v.paidPaise)}</Table.Td>
                      <Table.Td ta="right">
                        <Button size="xs" variant="light" onClick={() => navigate(`/billing/${v.id}`)}>
                          Open
                        </Button>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            )}
          </Tabs.Panel>
        </Tabs>
      </Card>
      {billing && <BillDialog visit={billing} onClose={() => setBilling(null)} />}
    </Stack>
  )
}
