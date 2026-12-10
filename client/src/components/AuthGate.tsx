import { useState, type FormEvent, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Logo } from '@/components/Logo'
import { ShimmerGrid } from '@/components/ShimmerGrid'
import { EmailNotConfirmedError, sessionApi, useRecovering, useUser } from '@/lib/session'

const MIN_PASSWORD = 8

/** Shows the app when someone is signed in, otherwise the login form. */
export function AuthGate({ children }: { children: ReactNode }) {
  const user = useUser()
  if (useRecovering()) return <NewPassword />
  return user ? <>{children}</> : <Login />
}

/** A password box with a button to show what was typed. `shown` is shared so a pair of boxes toggles together. */
function PasswordInput({
  shown,
  onToggle,
  ...props
}: { shown: boolean; onToggle: () => void } & Omit<React.ComponentProps<typeof Input>, 'type'>) {
  return (
    <div className="relative">
      <Input {...props} type={shown ? 'text' : 'password'} className="pr-10" />
      <button
        type="button"
        onClick={onToggle}
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
      >
        {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
}

type Mode = 'sign-in' | 'sign-up' | 'forgot'

const copy: Record<Mode, { title: string; button: string; busy: string }> = {
  'sign-in': { title: 'Sign in', button: 'Sign in', busy: 'Signing in...' },
  'sign-up': { title: 'Create an account', button: 'Create account', busy: 'Creating...' },
  forgot: { title: 'Reset your password', button: 'Email me a link', busy: 'Sending...' },
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-screen items-center justify-center p-4">
      <ShimmerGrid />
      <div className="grid w-full max-w-sm gap-4 rounded-xl border bg-card/90 p-6 shadow-lg backdrop-blur">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <Logo className="size-8" />
          Timefulness
        </h1>
        <h2 className="text-sm text-muted-foreground">{title}</h2>
        {children}
      </div>
    </div>
  )
}

function Login() {
  const [mode, setMode] = useState<Mode>('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(false)

  async function resend() {
    setError(null)
    setBusy(true)
    try {
      await sessionApi.resendConfirmation(email.trim())
      setNotice('We sent a new confirmation email. It can take a minute, and may land in spam.')
      setUnconfirmed(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  function switchTo(next: Mode) {
    setMode(next)
    setConfirm('')
    setShowPassword(false)
    setError(null)
    setNotice(null)
    setUnconfirmed(false)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    setUnconfirmed(false)
    setBusy(true)
    try {
      if (mode === 'sign-in') {
        await sessionApi.signIn(email.trim(), password)
      } else if (mode === 'sign-up') {
        if (password !== confirm) {
          setError("The passwords don't match.")
          return
        }
        if ((await sessionApi.signUp(email.trim(), password)) === 'confirm-email') {
          setNotice('Check your email for a link to confirm your account, then sign in.')
          setMode('sign-in')
        }
      } else {
        await sessionApi.sendPasswordReset(email.trim())
        setNotice('If that email has an account, a reset link is on its way.')
        setMode('sign-in')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
      setUnconfirmed(err instanceof EmailNotConfirmedError)
    } finally {
      setBusy(false)
    }
  }

  const { title, button, busy: busyLabel } = copy[mode]
  const linkClass = 'text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground'

  return (
    <Card title={title}>
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </div>
        {mode !== 'forgot' && (
          <div className="grid gap-1.5">
            <Label htmlFor="password">Password</Label>
            <PasswordInput
              id="password"
              shown={showPassword}
              onToggle={() => setShowPassword((v) => !v)}
              autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
              minLength={mode === 'sign-up' ? MIN_PASSWORD : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mode === 'sign-up' && <p className="text-xs text-muted-foreground">At least {MIN_PASSWORD} characters.</p>}
          </div>
        )}
        {mode === 'sign-up' && (
          <div className="grid gap-1.5">
            <Label htmlFor="confirm-password">Confirm password</Label>
            <PasswordInput
              id="confirm-password"
              shown={showPassword}
              onToggle={() => setShowPassword((v) => !v)}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
            {confirm && password !== confirm && <p className="text-xs text-destructive">Passwords don't match yet.</p>}
          </div>
        )}
        {mode === 'sign-up' && (
          <p className="text-xs text-muted-foreground">
            Your events are private to your account. The AI features send what you type, and the event data needed to answer a
            question, to OpenAI.
          </p>
        )}
        {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {unconfirmed && (
          <Button type="button" variant="outline" disabled={busy} onClick={resend}>
            Resend confirmation email
          </Button>
        )}
        <Button type="submit" disabled={busy || !email || (mode !== 'forgot' && !password) || (mode === 'sign-up' && !confirm)}>
          {busy ? busyLabel : button}
        </Button>
      </form>
      <div className="flex justify-between">
        {mode === 'sign-in' ? (
          <>
            <button type="button" className={linkClass} onClick={() => switchTo('sign-up')}>
              Create an account
            </button>
            <button type="button" className={linkClass} onClick={() => switchTo('forgot')}>
              Forgot password?
            </button>
          </>
        ) : (
          <button type="button" className={linkClass} onClick={() => switchTo('sign-in')}>
            Back to sign in
          </button>
        )}
      </div>
    </Card>
  )
}

/** Shown after following a password reset link. */
function NewPassword() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (password !== confirm) {
      setError("The passwords don't match.")
      return
    }
    setBusy(true)
    try {
      await sessionApi.setNewPassword(password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
      setBusy(false)
    }
  }

  return (
    <Card title="Choose a new password">
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="new-password">New password</Label>
          <PasswordInput
            id="new-password"
            shown={showPassword}
            onToggle={() => setShowPassword((v) => !v)}
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
          />
          <p className="text-xs text-muted-foreground">At least {MIN_PASSWORD} characters.</p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="confirm-new-password">Confirm new password</Label>
          <PasswordInput
            id="confirm-new-password"
            shown={showPassword}
            onToggle={() => setShowPassword((v) => !v)}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          {confirm && password !== confirm && <p className="text-xs text-destructive">Passwords don't match yet.</p>}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy || password.length < MIN_PASSWORD || !confirm}>
          {busy ? 'Saving...' : 'Save password'}
        </Button>
      </form>
    </Card>
  )
}
