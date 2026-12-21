import { assertNonNegativePaise, divRoundHalfUp, formatRupees, MoneyError, type Paise } from './money'

/**
 * Billing arithmetic, in the order the clinic asked for:
 *   gross = price × qty
 *   taxable (discounted base) = gross − discount   (a discount can never exceed gross)
 *   tax = taxable × rate, split equally into CGST and SGST (intra-state supply)
 *   total = taxable + tax
 * Rates are in basis points: 500 = 5%, 1800 = 18%, 0 = exempt.
 * Each line is rounded on its own, to the paisa, half up.
 */

export type Discount = { type: 'pct'; bp: number } | { type: 'flat'; paise: Paise }

export interface LineInput {
  unitPricePaise: Paise
  qty: number
  discount?: Discount | null
  taxRateBp: number
}

export interface LineAmounts {
  grossPaise: Paise
  discountPaise: Paise
  taxablePaise: Paise
  cgstPaise: Paise
  sgstPaise: Paise
  taxPaise: Paise
  totalPaise: Paise
}

export class BillingError extends MoneyError {
  constructor(message: string) {
    super(message)
    this.name = 'BillingError'
  }
}

export const MAX_QTY = 999

export function assertTaxRateBp(rateBp: number): void {
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10000) {
    throw new BillingError(`Tax rate must be between 0% and 100%, got ${rateBp} basis points`)
  }
  if (rateBp % 2 !== 0) {
    throw new BillingError('Tax rate must split evenly into CGST and SGST (use an even number of basis points)')
  }
}

export function discountPaise(grossPaise: Paise, discount: Discount | null | undefined): Paise {
  if (!discount) return 0
  if (discount.type === 'pct') {
    if (!Number.isInteger(discount.bp) || discount.bp < 0 || discount.bp > 10000) {
      throw new BillingError('A percentage discount must be between 0% and 100%')
    }
    return divRoundHalfUp(grossPaise * discount.bp, 10000)
  }
  assertNonNegativePaise(discount.paise, 'Discount')
  if (discount.paise > grossPaise) {
    throw new BillingError(
      `Discount of ${formatRupees(discount.paise)} is more than the price of ${formatRupees(grossPaise)}`
    )
  }
  return discount.paise
}

export function computeLine(input: LineInput): LineAmounts {
  const { unitPricePaise, qty, taxRateBp } = input
  assertNonNegativePaise(unitPricePaise, 'Price')
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
    throw new BillingError(`Quantity must be a whole number from 1 to ${MAX_QTY}`)
  }
  assertTaxRateBp(taxRateBp)

  const grossPaise = unitPricePaise * qty
  assertNonNegativePaise(grossPaise, 'Price × quantity')
  const discount = discountPaise(grossPaise, input.discount)
  const taxablePaise = grossPaise - discount
  const halfRateBp = taxRateBp / 2
  const cgstPaise = divRoundHalfUp(taxablePaise * halfRateBp, 10000)
  const sgstPaise = cgstPaise
  const taxPaise = cgstPaise + sgstPaise
  return {
    grossPaise,
    discountPaise: discount,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    taxPaise,
    totalPaise: taxablePaise + taxPaise
  }
}

export interface BillTotals {
  grossPaise: Paise
  discountPaise: Paise
  taxablePaise: Paise
  cgstPaise: Paise
  sgstPaise: Paise
  taxPaise: Paise
  /** Sum of line totals, before rounding to the rupee. */
  subtotalPaise: Paise
  /** Between −50 and +50 paise when rounding to the rupee, otherwise 0. */
  roundOffPaise: Paise
  totalPaise: Paise
}

export function summarizeBill(lines: LineAmounts[], options: { roundToRupee?: boolean } = {}): BillTotals {
  const { roundToRupee = true } = options
  const sum = (key: keyof LineAmounts): Paise => lines.reduce((acc, line) => acc + line[key], 0)
  const subtotalPaise = sum('totalPaise')
  const roundedPaise = roundToRupee ? divRoundHalfUp(subtotalPaise, 100) * 100 : subtotalPaise
  return {
    grossPaise: sum('grossPaise'),
    discountPaise: sum('discountPaise'),
    taxablePaise: sum('taxablePaise'),
    cgstPaise: sum('cgstPaise'),
    sgstPaise: sum('sgstPaise'),
    taxPaise: sum('taxPaise'),
    subtotalPaise,
    roundOffPaise: roundedPaise - subtotalPaise,
    totalPaise: roundedPaise
  }
}

export type DocType = 'bill_of_supply' | 'tax_invoice' | 'invoice_cum_bos'

/**
 * Exempt lines alone → bill of supply; taxable lines alone → tax invoice;
 * a mix → invoice-cum-bill of supply (Rule 46A, CGST Rules — to be confirmed by the clinic's CA).
 */
export function docTypeFor(taxRatesBp: number[]): DocType {
  if (taxRatesBp.length === 0) throw new BillingError('A bill needs at least one line')
  const taxable = taxRatesBp.filter((rate) => rate > 0).length
  if (taxable === 0) return 'bill_of_supply'
  if (taxable === taxRatesBp.length) return 'tax_invoice'
  return 'invoice_cum_bos'
}

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  bill_of_supply: 'Bill of supply',
  tax_invoice: 'Tax invoice',
  invoice_cum_bos: 'Invoice-cum-bill of supply'
}

export interface TaxRow {
  taxRateBp: number
  taxablePaise: Paise
  cgstPaise: Paise
  sgstPaise: Paise
}

/** Tax summary by rate, as printed at the foot of a GST invoice. */
export function taxSummaryByRate(lines: Array<LineAmounts & { taxRateBp: number }>): TaxRow[] {
  const rows = new Map<number, TaxRow>()
  for (const line of lines) {
    const row = rows.get(line.taxRateBp) ?? { taxRateBp: line.taxRateBp, taxablePaise: 0, cgstPaise: 0, sgstPaise: 0 }
    row.taxablePaise += line.taxablePaise
    row.cgstPaise += line.cgstPaise
    row.sgstPaise += line.sgstPaise
    rows.set(line.taxRateBp, row)
  }
  return [...rows.values()].sort((a, b) => a.taxRateBp - b.taxRateBp)
}

export type PaymentState = 'unpaid' | 'partial' | 'paid' | 'overpaid'

/** Payments are signed: refunds are negative. */
export function paymentStatus(totalPaise: Paise, payments: Paise[]): { paidPaise: Paise; outstandingPaise: Paise; state: PaymentState } {
  const paidPaise = payments.reduce((acc, amount) => acc + amount, 0)
  const outstandingPaise = totalPaise - paidPaise
  let state: PaymentState
  if (outstandingPaise < 0) state = 'overpaid'
  else if (outstandingPaise === 0) state = 'paid'
  else if (paidPaise > 0) state = 'partial'
  else state = 'unpaid'
  return { paidPaise, outstandingPaise, state }
}
