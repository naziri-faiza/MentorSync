import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertCircle, CheckCircle2, Code2, GraduationCap, Terminal } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import type { UserRole } from '../types'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'

export function RegisterPage() {
  const { signUp, isConfigured } = useAuth()
  const navigate = useNavigate()

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<UserRole>('student')
  const [error, setError] = useState<string | null>(null)
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setConfirmationMessage(null)

    if (!fullName.trim()) {
      setError('Please enter your full name.')
      return
    }
    if (!email.trim()) {
      setError('Please enter a valid email address.')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }

    setSubmitting(true)
    try {
      const { needsEmailConfirmation } = await signUp({
        email: email.trim(),
        password,
        fullName: fullName.trim(),
        role,
      })

      if (needsEmailConfirmation) {
        setConfirmationMessage(
          'Account created! Please check your email to confirm your address before signing in.'
        )
      } else {
        navigate('/dashboard', { replace: true })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-12">
      <div className="pointer-events-none absolute -top-24 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-[#9a8cff]/12 blur-3xl" />
      <div className="relative w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#2ef2c5]/25 to-[#9a8cff]/25 text-[#2ef2c5] ring-1 ring-[#2ef2c5]/40 shadow-[0_0_25px_rgba(46,242,197,0.18)]">
            <Code2 className="h-5 w-5" />
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
            Create your <span className="italic text-[#b8f3e6]">account</span>
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Choose your role to begin your mentorship journey
          </p>
        </div>

        {!isConfigured && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-medium">Supabase not configured</p>
              <p className="mt-0.5 text-amber-200/80">
                Add <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to{' '}
                <code className="font-mono">client/.env</code>.
              </p>
            </div>
          </div>
        )}

        <Card className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            {confirmationMessage && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{confirmationMessage}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <span className="block text-xs font-medium uppercase tracking-wider text-slate-300">
                Account Role
              </span>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRole('student')}
                  className={`flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                    role === 'student'
                      ? 'border-[#2ef2c5]/70 bg-[#2ef2c5]/10 text-slate-100 shadow-[0_0_20px_rgba(46,242,197,0.12)]'
                      : 'border-white/10 bg-[#081324]/70 text-slate-400 hover:border-white/20'
                  }`}
                >
                  <GraduationCap
                    className={`h-4 w-4 ${
                      role === 'student' ? 'text-[#2ef2c5]' : 'text-slate-500'
                    }`}
                  />
                  <span className="text-sm font-medium">Student</span>
                  <span className="text-[11px] leading-tight text-slate-400">
                    Join assigned 1-to-1 sessions
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setRole('mentor')}
                  className={`flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                    role === 'mentor'
                      ? 'border-[#9a8cff]/70 bg-[#9a8cff]/12 text-slate-100 shadow-[0_0_20px_rgba(154,140,255,0.15)]'
                      : 'border-white/10 bg-[#081324]/70 text-slate-400 hover:border-white/20'
                  }`}
                >
                  <Terminal
                    className={`h-4 w-4 ${
                      role === 'mentor' ? 'text-[#b4a7ff]' : 'text-slate-500'
                    }`}
                  />
                  <span className="text-sm font-medium">Mentor</span>
                  <span className="text-[11px] leading-tight text-slate-400">
                    Create sessions &amp; lead code
                  </span>
                </button>
              </div>
            </div>

            <Input
              label="Full Name"
              type="text"
              autoComplete="name"
              placeholder="Alex Rivera"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />

            <Input
              label="Email"
              type="email"
              autoComplete="email"
              placeholder="alex@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />

            <Input
              label="Password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            <Button
              type="submit"
              className="w-full"
              size="lg"
              loading={submitting}
              disabled={!isConfigured}
            >
              Create account
            </Button>
          </form>
        </Card>

        <p className="text-center text-sm text-slate-400">
          Already have an account?{' '}
          <Link
            to="/login"
            className="font-medium text-[#2ef2c5] hover:text-[#b8f3e6]"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
