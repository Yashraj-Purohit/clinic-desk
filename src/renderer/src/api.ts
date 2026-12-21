import type { Channel, Channels } from '@shared/ipc'
import type { ErrorCode } from '@shared/errors'

export class ClinicError extends Error {
  readonly code: ErrorCode
  readonly details?: unknown
  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message)
    this.code = code
    this.details = details
  }
}

const signedOutListeners = new Set<() => void>()

/** Called whenever a request finds the session has ended (idle lock or sign-out). */
export function onSignedOut(listener: () => void): () => void {
  signedOutListeners.add(listener)
  return () => signedOutListeners.delete(listener)
}

export const hasBridge = (): boolean => typeof window !== 'undefined' && Boolean(window.clinic)

export async function call<C extends Channel>(channel: C, ...args: Channels[C]['args']): Promise<Channels[C]['result']> {
  if (!window.clinic) throw new ClinicError('FORBIDDEN', 'Clinic data opens only inside the Clinic Desk app window, not in a web browser.')
  const result = await window.clinic.invoke(channel, ...args)
  if (result.ok) return result.data as Channels[C]['result']
  if (result.code === 'NOT_SIGNED_IN') signedOutListeners.forEach((l) => l())
  throw new ClinicError(result.code, result.message, result.details)
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
