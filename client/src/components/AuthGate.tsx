import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, auth, UnauthorizedError } from '@/lib/api'

/** Shows the app when signed in (or when the server has auth turned off), otherwise a login form. */
export function AuthGate({ children }: { children: ReactNode }) {
  const session = useQuery({
    queryKey: ['session'],
    queryFn: api.getSession,
    retry: false,
    staleTime: Infinity,
    // Always try, even offline: a failed check should say so, not wait forever.
    networkMode: 'always',
  })

  if (session.isPending) {
    return <p className="p-6 text-sm text-muted-foreground">Loading...</p>
  }
  if (session.error instanceof UnauthorizedError) return <Login />
  // Couldn't reach the server (e.g. offline) but we were signed in before: open the app with
  // the data saved on this device. If the login has expired, the first request that gets
  // through will show the login form.
  if (session.isError && auth.getToken()) return <>{children}</>
  if (session.isError) {
    return (
      <div className="mx-auto max-w-sm space-y-3 p-6 text-sm">
        <p className="text-destructive">Couldn't reach the server. {session.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => session.refetch()}>
          Try again
        </Button>
      </div>
    )
  }
  return <>{children}</>
}

function Login() {
  const queryClient = useQueryClient()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const { token } = await api.login(password)
      auth.setToken(token)
      await queryClient.invalidateQueries({ queryKey: ['session'] })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="grid w-full max-w-sm gap-4 rounded-xl border p-6">
        <h1 className="text-lg font-semibold">Timefulness</h1>
        <div className="grid gap-1.5">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy || !password}>
          {busy ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>
    </div>
  )
}
