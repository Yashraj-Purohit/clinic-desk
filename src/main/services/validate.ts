import { AppError } from '@shared/errors'

/** Input from the screens is untrusted: check shape and size here, before it reaches SQL. */

export function obj(value: unknown, what = 'request'): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new AppError('INVALID', `Invalid ${what}`)
  return value as Record<string, unknown>
}

export function text(value: unknown, label: string, opts: { max?: number; required?: boolean } = {}): string {
  const { max = 200, required = true } = opts
  if (value === undefined || value === null) value = ''
  if (typeof value !== 'string') throw new AppError('INVALID', `${label} must be text`)
  const trimmed = value.normalize('NFKC').trim().replace(/\s+/g, ' ')
  if (required && trimmed.length === 0) throw new AppError('INVALID', `${label} is required`)
  if (trimmed.length > max) throw new AppError('INVALID', `${label} is too long (at most ${max} characters)`)
  return trimmed
}

export function optionalText(value: unknown, label: string, max = 500): string | null {
  const t = text(value, label, { max, required: false })
  return t.length ? t : null
}

export function int(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new AppError('INVALID', `${label} must be a whole number from ${min} to ${max}`)
  }
  return value
}

export function bool(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new AppError('INVALID', `${label} must be yes or no`)
  return value
}

export function oneOf<T extends string>(value: unknown, label: string, options: readonly T[]): T {
  if (typeof value !== 'string' || !options.includes(value as T)) throw new AppError('INVALID', `Choose a ${label.toLowerCase()}`)
  return value as T
}

export function id(value: unknown, label = 'id'): number {
  return int(value, label, 1, Number.MAX_SAFE_INTEGER)
}
