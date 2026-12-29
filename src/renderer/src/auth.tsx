import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Alert, Center, Loader } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import type { SessionUser, SetupStatus } from '@shared/auth'
import { call, errorMessage, hasBridge, onSignedOut } from './api'
import { Login } from './pages/Login'
import { CannotOpen, Setup } from './pages/Setup'

interface AuthState {
  user: SessionUser
  signOut(reason?: string): Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth outside AuthGate')
  return value
}

/** Shows setup, then sign-in, and only then the app itself. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [setup, setSetup] = useState<SetupStatus | null>(null)
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const [status, me] = await Promise.all([call('auth:setupStatus'), call('auth:me')])
      setSetup(status)
      setUser(me)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!hasBridge()) {
      setError('Clinic data opens only inside the Clinic Desk app window, not in a web browser.')
      setLoading(false)
      return
    }
    void refresh()
    return onSignedOut(() => {
      setUser(null)
      setNotice('The screen was locked because nobody used it for a while. Please sign in again.')
    })
  }, [refresh])

  const signOut = useCallback(async (reason?: string) => {
    await call('auth:logout').catch(() => undefined)
    setUser(null)
    setNotice(reason ?? null)
  }, [])

  if (loading) {
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    )
  }
  if (error) {
    return (
      <Center h="100vh" p="xl">
        <Alert color="red" icon={<IconAlertTriangle />} title="Clinic Desk can’t start" maw={560}>
          {error}
        </Alert>
      </Center>
    )
  }
  if (setup?.cannotOpen) return <CannotOpen problem={setup.cannotOpen} />
  if (setup && (setup.needsAccount || (setup.recoveryKeyPending && user?.role === 'admin'))) {
    return (
      <Setup
        status={setup}
        onAccountCreated={(u) => setUser(u)}
        onDone={(status) => {
          setSetup(status)
        }}
      />
    )
  }
  if (!user) {
    return (
      <Login
        notice={notice}
        onSignedIn={(u) => {
          setNotice(null)
          setUser(u)
          void refresh()
        }}
      />
    )
  }
  return <AuthContext.Provider value={{ user, signOut }}>{children}</AuthContext.Provider>
}
