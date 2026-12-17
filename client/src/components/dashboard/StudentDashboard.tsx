import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Clock,
  GraduationCap,
  KeyRound,
} from 'lucide-react'
import type { MentorshipSession, Profile, SessionStatus } from '../../types'
import { sessionsApi } from '../../lib/api'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Input } from '../ui/Input'

interface StudentDashboardProps {
  profile: Profile
  accessToken: string
  sessions: MentorshipSession[]
  loading: boolean
  error: string | null
  onSessionsChanged: () => Promise<void>
}

const statusTone: Record<SessionStatus, 'amber' | 'emerald' | 'neutral'> = {
  pending: 'amber',
  active: 'emerald',
  ended: 'neutral',
}

function extractInviteToken(rawInput: string): string {
  const trimmed = rawInput.trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    const tokenParam = parsed.searchParams.get('invite')
    if (tokenParam) return tokenParam.trim()
  } catch {
    // Input is a raw token rather than a URL
  }
  return trimmed
}

export function StudentDashboard({
  profile,
  accessToken,
  sessions,
  loading,
  error,
  onSessionsChanged,
}: StudentDashboardProps) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [inviteInput, setInviteInput] = useState(() => searchParams.get('invite') ?? '')
  const [joinError, setJoinError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)

  async function handleJoinSession(e: FormEvent) {
    e.preventDefault()
    setJoinError(null)

    const token = extractInviteToken(inviteInput)
    if (!token) {
      setJoinError('Please paste an invitation code or private session link.')
      return
    }

    setJoining(true)
    try {
      const { session } = await sessionsApi.joinByToken(accessToken, token)
      await onSessionsChanged()
      navigate(`/session/${session.id}`)
    } catch (err) {
      setJoinError(
        err instanceof Error ? err.message : 'Unable to join session with this code.'
      )
    } finally {
      setJoining(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#0b1b32]/90 via-[#0a1628]/90 to-[#111c36]/90 p-7 shadow-[0_20px_50px_rgba(2,8,20,0.45)]">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#9a8cff]/12 blur-3xl" />
        <p className="relative text-[11px] font-semibold uppercase tracking-[0.18em] text-[#2ef2c5]">
          Student Workspace
        </p>
        <h1 className="font-display relative mt-1.5 text-3xl font-semibold tracking-tight text-white">
          Welcome, <span className="italic text-[#b8f3e6]">{profile.full_name}</span>
        </h1>
        <p className="relative mt-1.5 text-sm text-slate-400">
          Join an assigned 1-to-1 mentorship session during its scheduled window using your invitation code or link.
        </p>
      </div>

      <Card className="p-6">
        <h2 className="text-base font-semibold text-slate-100">Join Private Session</h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Your account must match the student assigned by the mentor, and the session must be within its scheduled time window.
        </p>

        <form onSubmit={handleJoinSession} className="mt-4 space-y-3" noValidate>
          {joinError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{joinError}</span>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Input
                label="Invitation Code or Private Link"
                placeholder="Paste invitation code or https://.../dashboard?invite=..."
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
                required
              />
            </div>
            <Button type="submit" loading={joining} className="sm:mb-0.5">
              <KeyRound className="h-4 w-4" />
              Join Session
            </Button>
          </div>
        </form>
      </Card>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Assigned Sessions ({sessions.length})
        </h2>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <Card className="p-8 text-center text-sm text-slate-400">
            Loading assigned sessions...
          </Card>
        ) : sessions.length === 0 ? (
          <Card className="flex flex-col items-center justify-center p-10 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-800 text-slate-400">
              <GraduationCap className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-medium text-slate-200">
              No assigned sessions yet
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              Once your mentor schedules a private session for you, it will appear here.
            </p>
          </Card>
        ) : (
          <div className="grid gap-3">
            {sessions.map((session) => (
              <Card
                key={session.id}
                className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-base font-medium text-slate-100">
                      {session.title}
                    </h3>
                    <Badge tone={statusTone[session.status]}>{session.status}</Badge>
                  </div>

                  {session.topic && (
                    <p className="text-xs text-slate-400">{session.topic}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span>
                      Mentor:{' '}
                      <strong className="font-medium text-slate-200">
                        {session.mentor?.full_name || 'Mentor'}
                      </strong>{' '}
                      ({session.mentor?.email})
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="h-3.5 w-3.5" />
                      {new Date(session.scheduled_start_at).toLocaleString()}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {session.duration_minutes} min
                    </span>
                  </div>
                </div>

                <Button
                  size="sm"
                  onClick={() => navigate(`/session/${session.id}`)}
                >
                  Open Workspace
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
