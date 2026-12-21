import { argon2id, argon2Verify } from 'hash-wasm'
import { randomBytes } from 'node:crypto'

/**
 * Password and PIN hashing with argon2id (pure WebAssembly: nothing to compile on Windows).
 * Default cost follows OWASP's minimum for argon2id: 19 MiB memory, 2 passes.
 */
export interface HashCost {
  memoryKiB: number
  iterations: number
}

export const DEFAULT_COST: HashCost = { memoryKiB: 19 * 1024, iterations: 2 }

export async function hashSecret(secret: string, cost: HashCost = DEFAULT_COST): Promise<string> {
  if (secret.length === 0) throw new Error('Cannot hash an empty password')
  return argon2id({
    password: secret.normalize('NFKC'),
    salt: randomBytes(16),
    parallelism: 1,
    iterations: cost.iterations,
    memorySize: cost.memoryKiB,
    hashLength: 32,
    outputType: 'encoded'
  })
}

export async function verifySecret(secret: string, encodedHash: string): Promise<boolean> {
  try {
    return await argon2Verify({ password: secret.normalize('NFKC'), hash: encodedHash })
  } catch {
    return false
  }
}

export function validateNewPassword(password: string): string | null {
  if (password.length < 8) return 'Use at least 8 characters'
  if (/^\d+$/.test(password)) return 'Use letters as well as numbers'
  return null
}

export function validatePin(pin: string): string | null {
  return /^\d{4}$/.test(pin) ? null : 'The PIN must be 4 digits'
}
