import { describe, expect, it } from 'vitest'
import { isIndianMobile, isSyntheticMobile, normalizeMobile, normalizeName } from '@shared/patients'

describe('normalizeName', () => {
  it.each([
    ['  Mrs. Priya  SHARMA ', 'priya sharma'],
    ['Dr. K. Venkat-Rao', 'k venkat rao'],
    ["D'Souza", 'd souza'],
    ['Smt Lakshmi', 'lakshmi'],
    ['Master Baby Arjun', 'arjun']
  ])('%s → %s', (input, out) => {
    expect(normalizeName(input)).toBe(out)
  })
})

describe('normalizeMobile', () => {
  it.each([
    ['+91 98480 12345', '9848012345'],
    ['098480-12345', '9848012345'],
    ['9848012345', '9848012345'],
    ['919848012345', '9848012345']
  ])('%s → %s', (input, out) => {
    expect(normalizeMobile(input)).toBe(out)
  })

  it.each(['12345', '98480123456', 'call me'])('rejects %s', (input) => {
    expect(normalizeMobile(input)).toBeNull()
  })

  it('tells real-format numbers from synthetic test numbers', () => {
    expect(isIndianMobile('9848012345')).toBe(true)
    expect(isIndianMobile('5500000001')).toBe(false)
    expect(isSyntheticMobile('5500000001')).toBe(true)
    expect(isSyntheticMobile('9848012345')).toBe(false)
  })
})
