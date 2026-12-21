import type { SessionUser } from '@shared/auth'

/**
 * Who is signed in on this PC. Lives only in the main process memory, never on disk.
 * The screen locks after a period with no activity, so an unattended desk isn't left open.
 */
export class Session {
  private user: SessionUser | null = null
  private lastActive = 0

  constructor(private readonly idleMs: number) {}

  signIn(user: SessionUser, now = Date.now()): void {
    this.user = user
    this.lastActive = now
  }

  signOut(): void {
    this.user = null
  }

  /** The signed-in user, or null once idle too long. Calling it counts as activity. */
  current(now = Date.now()): SessionUser | null {
    if (this.user && now - this.lastActive > this.idleMs) this.user = null
    if (this.user) this.lastActive = now
    return this.user
  }
}
