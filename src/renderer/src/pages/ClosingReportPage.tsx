import { useEffect, useState } from 'react'
import { Alert, Anchor, Button, Card, Group, Loader, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { IconFileSpreadsheet, IconFileTypePdf, IconPrinter } from '@tabler/icons-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { METHOD_LABEL } from '@shared/billing'
import { istDate } from '@shared/dates'
import type { ClosingReport } from '@shared/reports'
import { call, errorMessage } from '../api'
import { formatDate, formatDateTime, formatRupees, formatTime, longDate } from '../format'
import { PageHeader, StatCard } from '../components/ui'

const money = (paise: number) => (paise ? formatRupees(paise) : '—')

export function ClosingReportPage() {
  const [params, setParams] = useSearchParams()
  const today = istDate(new Date())
  const from = params.get('from') ?? today
  const to = params.get('to') ?? from
  const [report, setReport] = useState<ClosingReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<'excel' | 'pdf' | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let live = true
    setError(null)
    setSaved(false)
    call('reports:closing', from, to).then(
      (r) => live && setReport(r),
      (e) => {
        if (!live) return
        setReport(null)
        setError(errorMessage(e))
      }
    )
    return () => {
      live = false
    }
  }, [from, to])

  // Until the new dates arrive, the old report stays on screen, faded, and can't be saved or printed.
  const current = report?.from === from && report.to === to

  async function save(format: 'excel' | 'pdf') {
    setSaving(format)
    setSaved(false)
    setError(null)
    try {
      setSaved(await call('reports:save', format, from, to))
    } catch (e) {
      setError(errorMessage(e))
    }
    setSaving(null)
  }

  return (
    <Stack gap="xl">
      <style>{'@page { size: A4 landscape; margin: 10mm }'}</style>
      <div className="no-print">
        <PageHeader
          title="Daily closing"
          subtitle="The day’s visits, what was billed, and the money that came in"
          actions={
            <>
              <Button variant="default" leftSection={<IconFileSpreadsheet size={18} />} disabled={!current} loading={saving === 'excel'} onClick={() => void save('excel')}>
                Save for Excel
              </Button>
              <Button variant="default" leftSection={<IconFileTypePdf size={18} />} disabled={!current} loading={saving === 'pdf'} onClick={() => void save('pdf')}>
                Save PDF
              </Button>
              <Button leftSection={<IconPrinter size={18} />} disabled={!current} onClick={() => window.print()}>
                Print
              </Button>
            </>
          }
        />
      </div>
      <Group className="no-print" align="flex-end">
        {/* Picking a day shows that day; a later "To" then makes it a range. */}
        <DatePickerInput label="Date" value={from} onChange={(d) => d && setParams({ from: d }, { replace: true })} valueFormat="D MMM YYYY" w={170} maxDate={today} firstDayOfWeek={1} />
        <DatePickerInput label="To" value={to} onChange={(d) => d && setParams({ from, to: d }, { replace: true })} valueFormat="D MMM YYYY" w={170} minDate={from} maxDate={today} firstDayOfWeek={1} />
      </Group>
      {error && (
        <Alert color="red" className="no-print">
          {error}
        </Alert>
      )}
      {saved && (
        <Alert color="leaf" className="no-print">
          Saved. The file isn’t locked like the clinic’s data, so keep it somewhere private.
        </Alert>
      )}
      {report ? (
        <div className={current ? undefined : 'stale'} aria-busy={!current}>
          <Sheet report={report} />
        </div>
      ) : (
        !error && <Loader />
      )}
    </Stack>
  )
}

function Sheet({ report: r }: { report: ClosingReport }) {
  const navigate = useNavigate()
  const t = r.totals
  const range = r.from !== r.to
  // Billed patients who are still in the clinic are already in the rows.
  const waiting = r.counts.booked + r.counts.checked_in - r.rows.filter((v) => v.status !== 'completed').length
  return (
    <Stack gap="xl" className="report">
      <div className="print-only">
        <Title order={2}>{r.clinicName}</Title>
        <Text>
          Daily closing report: {longDate(r.from)}
          {range && ` to ${longDate(r.to)}`} · made {formatDateTime(r.madeAt)}
        </Text>
      </div>

      <SimpleGrid cols={4} className="no-print">
        <StatCard label="Patients visited" value={t.patients} hint={`Consultations ${t.consultations} · Procedures ${t.procedures}`} />
        <StatCard label="Billed" value={formatRupees(t.billedPaise)} hint={t.unbilledVisits ? `${formatRupees(t.unbilledPaise)} not billed yet` : 'Every visit is billed'} />
        <StatCard label="Money received" value={formatRupees(r.moneyNetPaise)} hint={r.money.map((m) => `${METHOD_LABEL[m.method]} ${formatRupees(m.netPaise)}`).join(' · ')} />
        <StatCard label="Outstanding" value={formatRupees(t.outstandingPaise)} hint="Billed but not paid, on these visits" color={t.outstandingPaise ? 'red.7' : undefined} />
      </SimpleGrid>

      {(t.unbilledVisits > 0 || waiting > 0) && (
        <Alert color="orange">
          {t.unbilledVisits > 0 && `${t.unbilledVisits} completed ${t.unbilledVisits === 1 ? 'visit is' : 'visits are'} not billed yet. `}
          {waiting > 0 && `${waiting} ${waiting === 1 ? 'appointment is' : 'appointments are'} still booked or checked in, so not counted here.`}
        </Alert>
      )}

      <Card padding={0}>
        {r.rows.length === 0 ? (
          <Text c="dimmed" ta="center" py={48}>
            No completed or billed visits {range ? 'on these dates' : 'on this day'}.
          </Text>
        ) : (
          <Table.ScrollContainer minWidth={960} type="native">
          <Table fz="xs" horizontalSpacing={6} verticalSpacing={6}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>#</Table.Th>
                <Table.Th>{range ? 'Date' : 'Time'}</Table.Th>
                <Table.Th>Patient</Table.Th>
                <Table.Th>Services</Table.Th>
                <Table.Th ta="right">Base price</Table.Th>
                <Table.Th ta="right">Discount</Table.Th>
                <Table.Th ta="right">After discount</Table.Th>
                <Table.Th ta="right">GST</Table.Th>
                <Table.Th ta="right">Total</Table.Th>
                <Table.Th ta="right">Received</Table.Th>
                <Table.Th ta="right">Outstanding</Table.Th>
                <Table.Th>Payment</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {r.rows.map((v, i) => (
                <Table.Tr key={v.id}>
                  <Table.Td>{i + 1}</Table.Td>
                  <Table.Td className="nowrap">{range ? formatDate(v.startsAt) : formatTime(v.startsAt)}</Table.Td>
                  <Table.Td>
                    <Anchor component="button" fz="xs" fw={600} c="dark" ta="left" onClick={() => navigate(v.invoiceId ? `/billing/${v.invoiceId}` : `/appointments/${v.id}`)}>
                      {v.patient.fullName}
                    </Anchor>
                    <Text fz={11} c="dimmed">
                      {v.patient.patientCode}
                    </Text>
                  </Table.Td>
                  <Table.Td miw={150}>{v.services}</Table.Td>
                  <Table.Td ta="right">{formatRupees(v.taxablePaise + v.discountExTaxPaise)}</Table.Td>
                  <Table.Td ta="right">{money(v.discountExTaxPaise)}</Table.Td>
                  <Table.Td ta="right">{formatRupees(v.taxablePaise)}</Table.Td>
                  <Table.Td ta="right">{money(v.taxPaise)}</Table.Td>
                  <Table.Td ta="right" fw={600}>
                    {formatRupees(v.totalPaise)}
                  </Table.Td>
                  <Table.Td ta="right">{money(v.receivedPaise)}</Table.Td>
                  <Table.Td ta="right" c={v.outstandingPaise ? 'red.7' : undefined}>
                    {money(v.outstandingPaise)}
                  </Table.Td>
                  <Table.Td>
                    {v.invoiceId ? (
                      v.methods.map((m) => METHOD_LABEL[m]).join(', ') || 'Unpaid'
                    ) : (
                      <Text fz="xs" fw={600} c="orange.8" className="nowrap">
                        Not billed
                      </Text>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
              {/* A body row, not a footer: browsers repeat footers on every printed page. */}
              <Table.Tr fw={700}>
                <Table.Td colSpan={4}>Total</Table.Td>
                <Table.Td ta="right">{formatRupees(t.basePaise)}</Table.Td>
                <Table.Td ta="right">{money(t.discountPaise)}</Table.Td>
                <Table.Td ta="right">{formatRupees(t.afterDiscountPaise)}</Table.Td>
                <Table.Td ta="right">{money(t.taxPaise)}</Table.Td>
                <Table.Td ta="right">{formatRupees(t.totalPaise)}</Table.Td>
                <Table.Td ta="right">{money(t.receivedPaise)}</Table.Td>
                <Table.Td ta="right">{money(t.outstandingPaise)}</Table.Td>
                <Table.Td />
              </Table.Tr>
            </Table.Tbody>
          </Table>
          </Table.ScrollContainer>
        )}
      </Card>

      <SimpleGrid cols={3} className="keep-together">
        <Figures
          title="Visits"
          rows={[
            ['Appointments booked', Object.values(r.counts).reduce((a, b) => a + b, 0)],
            ['Completed visits', r.counts.completed],
            ['Still booked or checked in', r.counts.booked + r.counts.checked_in],
            ['Cancelled', r.counts.cancelled],
            ['No show', r.counts.no_show],
            ['Patients visited', t.patients],
            ['Consultations', t.consultations],
            ['Procedures', t.procedures]
          ]}
        />
        <Figures
          title="Completed or billed visits, in rupees"
          rows={[
            ['Before discounts', formatRupees(t.basePaise)],
            ['Discounts', formatRupees(t.discountPaise)],
            ['After discounts', formatRupees(t.afterDiscountPaise)],
            ['GST', formatRupees(t.taxPaise)],
            ...(t.roundOffPaise ? [['Round off', formatRupees(t.roundOffPaise)] as [string, string]] : []),
            ['Total', formatRupees(t.totalPaise)],
            ['Billed', formatRupees(t.billedPaise)],
            ['Not billed yet', formatRupees(t.unbilledPaise)],
            ['Received on these visits', formatRupees(t.receivedPaise)],
            ['Outstanding', formatRupees(t.outstandingPaise)]
          ]}
        />
        <Figures
          title={range ? 'Money received on these dates' : 'Money received this day'}
          rows={[
            ...r.money.map((m): [string, string] => [METHOD_LABEL[m.method], formatRupees(m.netPaise) + (m.refundPaise ? ` (after ${formatRupees(m.refundPaise)} refunded)` : '')]),
            ['Total', formatRupees(r.moneyNetPaise)],
            ...(r.moneyOtherVisitsPaise ? [['Part of this for visits on other dates', formatRupees(r.moneyOtherVisitsPaise)] as [string, string]] : [])
          ]}
        />
      </SimpleGrid>
    </Stack>
  )
}

function Figures({ title, rows }: { title: string; rows: Array<[string, string | number]> }) {
  return (
    <Card padding="md">
      <Text fw={700} mb="xs">
        {title}
      </Text>
      {rows.map(([label, value]) => (
        <Group key={label} justify="space-between" wrap="nowrap" fz="sm" py={2} fw={label === 'Total' ? 700 : undefined}>
          <span>{label}</span>
          <Text span fz="sm" ta="right" fw="inherit">
            {value}
          </Text>
        </Group>
      ))}
    </Card>
  )
}
