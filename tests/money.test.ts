import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { divRoundHalfUp, formatRupees, MoneyError, parseRupees } from '@shared/money'

describe('divRoundHalfUp', () => {
  it('rounds half away from zero', () => {
    expect(divRoundHalfUp(5, 10)).toBe(1)
    expect(divRoundHalfUp(4, 10)).toBe(0)
    expect(divRoundHalfUp(15, 10)).toBe(2)
    expect(divRoundHalfUp(-5, 10)).toBe(-1)
    expect(divRoundHalfUp(0, 7)).toBe(0)
  })

  it('never differs from the exact quotient by more than half', () => {
    return fc.assert(
      fc.property(fc.integer({ min: -1e12, max: 1e12 }), fc.integer({ min: 1, max: 1e6 }), (n, d) => {
        const q = divRoundHalfUp(n, d)
        expect(Math.abs(q * d - n) * 2).toBeLessThanOrEqual(d)
      })
    )
  })

  it('refuses fractions and zero denominators', () => {
    expect(() => divRoundHalfUp(1.5, 2)).toThrow(MoneyError)
    expect(() => divRoundHalfUp(1, 0)).toThrow(MoneyError)
  })
})

describe('parseRupees', () => {
  it.each([
    ['1500', 150000],
    ['1,500', 150000],
    ['₹ 1,500.5', 150050],
    ['0.05', 5],
    ['12,34,567.89', 123456789]
  ])('parses %s', (input, paise) => {
    expect(parseRupees(input)).toBe(paise)
  })

  it.each(['', 'abc', '-100', '1.234', '1.2.3', '१००'])('rejects %s', (input) => {
    expect(() => parseRupees(input)).toThrow(MoneyError)
  })
})

describe('formatRupees', () => {
  it.each([
    [0, '₹0.00'],
    [5, '₹0.05'],
    [150000, '₹1,500.00'],
    [123456789, '₹12,34,567.89'],
    [10000000000, '₹10,00,00,000.00'],
    [-239000, '-₹2,390.00']
  ])('formats %i paise as %s', (paise, text) => {
    expect(formatRupees(paise)).toBe(text)
  })

  it('round-trips with parseRupees', () => {
    return fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e12 }), (paise) => {
        expect(parseRupees(formatRupees(paise))).toBe(paise)
      })
    )
  })
})
