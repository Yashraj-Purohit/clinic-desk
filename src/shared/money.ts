/**
 * Money is always a whole number of paise (₹1 = 100 paise).
 * Never store or add amounts as floating-point rupees: 0.1 + 0.2 !== 0.3.
 */
export type Paise = number

export class MoneyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MoneyError'
  }
}

export function assertPaise(value: number, label = 'Amount'): void {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} must be a whole number of paise, got ${value}`)
  }
}

export function assertNonNegativePaise(value: number, label = 'Amount'): void {
  assertPaise(value, label)
  if (value < 0) throw new MoneyError(`${label} cannot be negative`)
}

/**
 * Integer division rounded half away from zero (₹0.005 → ₹0.01), using integers only.
 */
export function divRoundHalfUp(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) {
    throw new MoneyError('divRoundHalfUp needs whole numbers')
  }
  if (denominator <= 0) throw new MoneyError('divRoundHalfUp needs a positive denominator')
  const sign = numerator < 0 ? -1 : 1
  const n = Math.abs(numerator)
  const quotient = Math.floor(n / denominator)
  const remainder = n - quotient * denominator
  const rounded = 2 * remainder >= denominator ? quotient + 1 : quotient
  return sign * rounded
}

/**
 * Parses what a person types ("1,500", "₹ 1500.5", "1500.50") into paise.
 * Rejects negatives, more than two decimals, and anything that isn't a number.
 */
export function parseRupees(input: string): Paise {
  const cleaned = input.replace(/[₹\s,]/g, '')
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned)
  if (!match) throw new MoneyError(`"${input}" is not a valid rupee amount`)
  const rupees = Number(match[1])
  const paise = Number((match[2] ?? '').padEnd(2, '0'))
  const total = rupees * 100 + paise
  assertPaise(total)
  return total
}

/** Indian digit grouping: 1234567 → "12,34,567". */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits
  const last3 = digits.slice(-3)
  let rest = digits.slice(0, -3)
  const parts: string[] = []
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2))
    rest = rest.slice(0, -2)
  }
  if (rest) parts.unshift(rest)
  return `${parts.join(',')},${last3}`
}

/** Formats paise as rupees: 12345678 → "₹1,23,456.78". */
export function formatRupees(paise: Paise, options: { symbol?: boolean } = {}): string {
  assertPaise(paise)
  const { symbol = true } = options
  const negative = paise < 0
  const abs = Math.abs(paise)
  const rupees = groupIndian(String(Math.floor(abs / 100)))
  const fraction = String(abs % 100).padStart(2, '0')
  return `${negative ? '-' : ''}${symbol ? '₹' : ''}${rupees}.${fraction}`
}
