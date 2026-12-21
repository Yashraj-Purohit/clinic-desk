import { describe, expect, it } from 'vitest'
import { ageOn, financialYear, istDate, istDayBoundsUtc } from '@shared/dates'
import { formatAppointmentRef, formatInvoiceNo, formatPatientCode } from '@shared/numbering'

describe('IST dates', () => {
  it('uses the IST calendar day, not the UTC one', () => {
    expect(istDate(new Date('2026-12-20T18:29:59Z'))).toBe('2026-12-20')
    expect(istDate(new Date('2026-12-20T18:30:00Z'))).toBe('2026-12-21')
  })

  it('gives UTC bounds for an IST day', () => {
    expect(istDayBoundsUtc('2026-12-21')).toEqual({ start: '2026-12-20T18:30:00.000Z', end: '2026-12-21T18:30:00.000Z' })
    expect(() => istDayBoundsUtc('21/12/2026')).toThrow()
  })

  it('switches financial year at midnight IST on 1 April', () => {
    expect(financialYear(new Date('2027-03-31T18:29:59Z'))).toBe('2026-27')
    expect(financialYear(new Date('2027-03-31T18:30:00Z'))).toBe('2027-28')
    expect(financialYear(new Date('2026-12-21T05:00:00Z'))).toBe('2026-27')
    expect(financialYear(new Date('2099-06-01T00:00:00Z'))).toBe('2099-00')
  })

  it('computes age in whole years', () => {
    expect(ageOn('1997-12-22', '2026-12-21')).toBe(28)
    expect(ageOn('1997-12-21', '2026-12-21')).toBe(29)
    expect(ageOn('2000-02-29', '2027-02-28')).toBe(26)
  })
})

describe('numbering', () => {
  it('formats invoice numbers within 16 characters', () => {
    expect(formatInvoiceNo('DC', '2026-27', 1)).toBe('DC/2026-27/00001')
    expect(() => formatInvoiceNo('CLINIC', '2026-27', 1)).toThrow(/longer than 16/)
    expect(() => formatInvoiceNo('D_', '2026-27', 1)).toThrow(/may only use/)
    expect(() => formatInvoiceNo('DC', '2026-27', 0)).toThrow()
  })

  it('formats patient codes and appointment references', () => {
    expect(formatPatientCode('DC', 123)).toBe('DC-000123')
    expect(formatAppointmentRef('2026-12-26', 14)).toBe('A-261226-014')
  })
})
