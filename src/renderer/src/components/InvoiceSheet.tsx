import type { InvoiceDetail } from '@shared/billing'
import { METHOD_LABEL } from '@shared/billing'
import { istDate } from '@shared/dates'
import { withoutTax } from '@shared/gst'

const amount = (paise: number) => (paise / 100).toFixed(2)
const day = (iso: string) => istDate(new Date(iso)).split('-').reverse().join('/')

/** The printed invoice, laid out like the clinic's existing one. */
export function InvoiceSheet({ invoice: v }: { invoice: InvoiceDetail }) {
  const c = v.clinic
  // As on the clinic's invoice: unit cost and discount are shown before GST, the total cost with it.
  const rows = v.lines.map((l) => ({ ...l, unit: withoutTax(l.unitPricePaise, l.taxRateBp), discount: withoutTax(l.discountPaise, l.taxRateBp) }))
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0)
  return (
    <div className="invoice" data-testid="invoice">
      {/* Here, not in styles.css: @page rules are global, and named pages print a blank second sheet. */}
      <style>{'@page { size: landscape; margin: 8mm }'}</style>
      <header>
        <div>
          <b>{c.doctorName}</b>
          {c.qualifications && <div>{c.qualifications}</div>}
          {c.registrationNo && <div>TSMC Reg. No. {c.registrationNo}</div>}
          {c.doctorPhone && <div>Mo: {c.doctorPhone}</div>}
        </div>
        <div>{v.logo && <img src={v.logo} alt={c.clinicName} />}</div>
        <div className="right">
          <b>{c.clinicName}</b>
          {c.addressLines.map((l) => (
            <div key={l}>{l}</div>
          ))}
          {c.gstin && <div>GSTIN: {c.gstin}</div>}
        </div>
      </header>
      {v.status === 'cancelled' && <div className="cancelled">CANCELLED: {v.cancelReason}</div>}
      <section className="who">
        <div>
          <b>Patient Name:</b> {v.patient.name}, <b>Patient ID:</b> {v.patient.code}, <b>Mob:</b> {v.patient.mobile.replace(/\s/g, '')}
          {v.patient.email && (
            <>
              , <b>E:</b> {v.patient.email}
            </>
          )}
        </div>
        <div className="right">
          <div>
            <b>Invoice No:</b> {v.invoiceNo}
          </div>
          <div>
            <b>Date:</b> {day(v.issuedAt)}
          </div>
        </div>
      </section>
      <table className="items">
        <thead>
          <tr>
            <th>Treatments &amp; Procedure</th>
            <th>CGST</th>
            <th>SGST</th>
            <th>Qty</th>
            <th>Unit Cost</th>
            <th>Discount</th>
            <th>Total cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>
                {i + 1}. {r.name} {r.hsn && <small>(HSN/SAC {r.hsn})</small>}
              </td>
              <td>{r.taxRateBp ? amount(r.cgstPaise) : '-'}</td>
              <td>{r.taxRateBp ? amount(r.sgstPaise) : '-'}</td>
              <td>{r.qty}</td>
              <td>{amount(r.unit)}</td>
              <td>{amount(r.discount)}</td>
              <td>{amount(r.totalPaise)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td>{amount(v.cgstPaise)}</td>
            <td>{amount(v.sgstPaise)}</td>
            <td>{sum((r) => r.qty)}</td>
            <td>{amount(sum((r) => r.unit * r.qty))}</td>
            <td>{amount(sum((r) => r.discount))}</td>
            <td>{amount(sum((r) => r.totalPaise))}</td>
          </tr>
        </tfoot>
      </table>
      <section className="money">
        <div>
          {v.payments.length > 0 && (
            <table className="receipts">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Receipt Number</th>
                  <th>Mode of payment</th>
                  <th>Amount paid</th>
                </tr>
              </thead>
              <tbody>
                {v.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{day(p.receivedAt)}</td>
                    <td>{p.receiptNo}</td>
                    <td>
                      {METHOD_LABEL[p.method]}
                      {p.amountPaise < 0 && ' (refund)'}
                    </td>
                    <td>{amount(p.amountPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="right totals">
          {v.roundOffPaise !== 0 && (
            <div>
              <b>Round off :</b> {amount(v.roundOffPaise)}
            </div>
          )}
          <div>
            <b>Grand Total :</b> {amount(v.totalPaise)}
          </div>
          {/* shortcut: always 0.00, as on the sample; add a real charge if the clinic starts collecting one. */}
          <div className="charge">
            <b>Payment charge :</b> 0.00
          </div>
          <div>
            <b>Amount to Pay :</b> {amount(v.totalPaise)}
          </div>
          <div>
            <b>Paid Amount :</b> {amount(v.paidPaise)}
          </div>
          {v.status === 'issued' && v.outstandingPaise !== 0 && (
            <div>
              <b>Balance :</b> {amount(v.outstandingPaise)}
            </div>
          )}
        </div>
      </section>
      <footer className="right">{c.doctorName}</footer>
    </div>
  )
}
