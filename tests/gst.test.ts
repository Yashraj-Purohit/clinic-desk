import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  BillingError,
  computeLine,
  docTypeFor,
  paymentStatus,
  summarizeBill,
  taxSummaryByRate,
  type Discount
} from '@shared/gst'

describe('computeLine', () => {
  it('matches the worked example in the plan (chemical peel, 10% off, 5% GST)', () => {
    expect(computeLine({ unitPricePaise: 200000, qty: 1, discount: { type: 'pct', bp: 1000 }, taxRateBp: 500 })).toEqual({
      grossPaise: 200000,
      discountPaise: 20000,
      taxablePaise: 180000,
      cgstPaise: 4500,
      sgstPaise: 4500,
      taxPaise: 9000,
      totalPaise: 189000
    })
  })

  it('charges no tax on an exempt consultation', () => {
    const line = computeLine({ unitPricePaise: 50000, qty: 1, taxRateBp: 0 })
    expect(line.taxPaise).toBe(0)
    expect(line.totalPaise).toBe(50000)
  })

  it('applies a flat discount and 18% GST', () => {
    const line = computeLine({ unitPricePaise: 333333, qty: 1, discount: { type: 'flat', paise: 33333 }, taxRateBp: 1800 })
    expect(line.taxablePaise).toBe(300000)
    expect(line.cgstPaise).toBe(27000)
    expect(line.totalPaise).toBe(354000)
  })

  it('rounds each half of the tax to the paisa, half up', () => {
    // 5% of ₹0.30 = 1.5 paise → CGST 2.5% = 0.75 → 1 paisa each half
    const line = computeLine({ unitPricePaise: 30, qty: 1, taxRateBp: 500 })
    expect(line.cgstPaise).toBe(1)
    expect(line.sgstPaise).toBe(1)
  })

  it('multiplies by quantity before discounting', () => {
    const line = computeLine({ unitPricePaise: 100000, qty: 3, discount: { type: 'pct', bp: 1000 }, taxRateBp: 0 })
    expect(line.grossPaise).toBe(300000)
    expect(line.discountPaise).toBe(30000)
  })

  it('refuses a discount bigger than the price', () => {
    expect(() => computeLine({ unitPricePaise: 50000, qty: 1, discount: { type: 'flat', paise: 50001 }, taxRateBp: 0 })).toThrow(
      /more than the price/
    )
    expect(() => computeLine({ unitPricePaise: 50000, qty: 1, discount: { type: 'pct', bp: 10001 }, taxRateBp: 0 })).toThrow(
      BillingError
    )
  })

  it('allows a 100% discount', () => {
    expect(computeLine({ unitPricePaise: 50000, qty: 1, discount: { type: 'pct', bp: 10000 }, taxRateBp: 500 }).totalPaise).toBe(0)
  })

  it.each([
    [{ unitPricePaise: -1, qty: 1, taxRateBp: 0 }],
    [{ unitPricePaise: 10.5, qty: 1, taxRateBp: 0 }],
    [{ unitPricePaise: 100, qty: 0, taxRateBp: 0 }],
    [{ unitPricePaise: 100, qty: 1.5, taxRateBp: 0 }],
    [{ unitPricePaise: 100, qty: 1, taxRateBp: 501 }],
    [{ unitPricePaise: 100, qty: 1, taxRateBp: 10002 }]
  ])('rejects invalid input %o', (input) => {
    expect(() => computeLine(input)).toThrow()
  })
})

const discountArb: fc.Arbitrary<Discount | null> = fc.oneof(
  fc.constant(null),
  fc.integer({ min: 0, max: 10000 }).map((bp) => ({ type: 'pct' as const, bp })),
  fc.integer({ min: 0, max: 5_000_000 }).map((paise) => ({ type: 'flat' as const, paise }))
)
const rateArb = fc.constantFrom(0, 500, 1200, 1800, 2800, 4000)

describe('computeLine invariants (random inputs)', () => {
  it('always adds up, and never lets the discount exceed the price', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5_000_000 }), fc.integer({ min: 1, max: 20 }), discountArb, rateArb, (price, qty, discount, rate) => {
        let line
        try {
          line = computeLine({ unitPricePaise: price, qty, discount, taxRateBp: rate })
        } catch (error) {
          // The only acceptable failure: a flat discount larger than price × qty.
          expect(error).toBeInstanceOf(BillingError)
          expect(discount?.type === 'flat' && discount.paise > price * qty).toBe(true)
          return
        }
        expect(line.discountPaise).toBeGreaterThanOrEqual(0)
        expect(line.discountPaise).toBeLessThanOrEqual(line.grossPaise)
        expect(line.taxablePaise).toBe(line.grossPaise - line.discountPaise)
        expect(line.cgstPaise).toBe(line.sgstPaise)
        expect(line.taxPaise).toBe(line.cgstPaise + line.sgstPaise)
        expect(line.totalPaise).toBe(line.taxablePaise + line.taxPaise)
        // Tax is within one paisa per half of the exact amount.
        expect(Math.abs(line.taxPaise * 10000 - line.taxablePaise * rate)).toBeLessThanOrEqual(10000)
        for (const value of Object.values(line)) expect(Number.isSafeInteger(value)).toBe(true)
      })
    )
  })
})

describe('summarizeBill', () => {
  const consult = computeLine({ unitPricePaise: 50000, qty: 1, taxRateBp: 0 })
  const peel = computeLine({ unitPricePaise: 200000, qty: 1, discount: { type: 'pct', bp: 1000 }, taxRateBp: 500 })

  it('matches the plan example: ₹2,390 payable', () => {
    expect(summarizeBill([consult, peel])).toMatchObject({
      grossPaise: 250000,
      discountPaise: 20000,
      taxablePaise: 230000,
      cgstPaise: 4500,
      sgstPaise: 4500,
      roundOffPaise: 0,
      totalPaise: 239000
    })
  })

  it('rounds the bill to the nearest rupee with a visible round-off', () => {
    const odd = computeLine({ unitPricePaise: 99950, qty: 1, taxRateBp: 0 })
    expect(summarizeBill([odd])).toMatchObject({ subtotalPaise: 99950, roundOffPaise: 50, totalPaise: 100000 })
    expect(summarizeBill([odd], { roundToRupee: false })).toMatchObject({ roundOffPaise: 0, totalPaise: 99950 })
  })

  it('keeps totals consistent for any set of lines', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ price: fc.integer({ min: 0, max: 2_000_000 }), qty: fc.integer({ min: 1, max: 5 }), bp: fc.integer({ min: 0, max: 10000 }), rate: rateArb }), {
          minLength: 1,
          maxLength: 12
        }),
        (rows) => {
          const lines = rows.map((r) => computeLine({ unitPricePaise: r.price, qty: r.qty, discount: { type: 'pct', bp: r.bp }, taxRateBp: r.rate }))
          const bill = summarizeBill(lines)
          expect(bill.subtotalPaise).toBe(bill.taxablePaise + bill.taxPaise)
          expect(bill.totalPaise).toBe(bill.subtotalPaise + bill.roundOffPaise)
          expect(bill.totalPaise % 100).toBe(0)
          expect(bill.roundOffPaise).toBeGreaterThanOrEqual(-49)
          expect(bill.roundOffPaise).toBeLessThanOrEqual(50)
        }
      )
    )
  })
})

describe('docTypeFor', () => {
  it('picks the GST document type from the lines', () => {
    expect(docTypeFor([0, 0])).toBe('bill_of_supply')
    expect(docTypeFor([500, 1800])).toBe('tax_invoice')
    expect(docTypeFor([0, 500])).toBe('invoice_cum_bos')
    expect(() => docTypeFor([])).toThrow(BillingError)
  })
})

describe('taxSummaryByRate', () => {
  it('groups taxable value and tax by rate', () => {
    const a = { ...computeLine({ unitPricePaise: 100000, qty: 1, taxRateBp: 500 }), taxRateBp: 500 }
    const b = { ...computeLine({ unitPricePaise: 50000, qty: 1, taxRateBp: 0 }), taxRateBp: 0 }
    const c = { ...computeLine({ unitPricePaise: 200000, qty: 1, taxRateBp: 500 }), taxRateBp: 500 }
    expect(taxSummaryByRate([a, b, c])).toEqual([
      { taxRateBp: 0, taxablePaise: 50000, cgstPaise: 0, sgstPaise: 0 },
      { taxRateBp: 500, taxablePaise: 300000, cgstPaise: 7500, sgstPaise: 7500 }
    ])
  })
})

describe('paymentStatus', () => {
  it('tracks part payments and refunds', () => {
    expect(paymentStatus(239000, [])).toEqual({ paidPaise: 0, outstandingPaise: 239000, state: 'unpaid' })
    expect(paymentStatus(239000, [200000])).toEqual({ paidPaise: 200000, outstandingPaise: 39000, state: 'partial' })
    expect(paymentStatus(239000, [200000, 39000])).toMatchObject({ outstandingPaise: 0, state: 'paid' })
    expect(paymentStatus(239000, [250000])).toMatchObject({ outstandingPaise: -11000, state: 'overpaid' })
    expect(paymentStatus(239000, [250000, -11000])).toMatchObject({ state: 'paid' })
  })
})
