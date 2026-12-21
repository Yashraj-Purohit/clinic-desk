/** Errors meant for the person at the desk: the message is shown as-is, so write it plainly. */
export type ErrorCode =
  | 'NOT_SIGNED_IN'
  | 'FORBIDDEN'
  | 'INVALID'
  | 'NOT_FOUND'
  | 'LOCKED'
  | 'DUPLICATE'
  | 'CONFLICT'
  | 'INTERNAL'

export class AppError extends Error {
  readonly code: ErrorCode
  readonly details?: unknown
  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.details = details
  }
}

/** What crosses from the main process to the screens: never a raw exception. */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; code: ErrorCode; message: string; details?: unknown }

export function isAppError(error: unknown): error is AppError {
  return error instanceof Error && typeof (error as AppError).code === 'string' && error.name === 'AppError'
}
