import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Check,
  Clock,
  Copy,
  Plus,
  StopCircle,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import type {
  MentorshipSession,
  Profile,
  SessionStatus,
  StudentAssignment,
} from '../../types'
import { sessionsApi, studentsApi } from '../../lib/api'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Input } from '../ui/Input'

interface MentorDashboardProps {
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

function getDefaultDateTimeInputs() {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`
  return { date, time }
}

export function MentorDashboard({
  profile,
  accessToken,
  sessions,
  loading,
  error,
  onSessionsChanged,
}: MentorDashboardProps) {
  const navigate = useNavigate()

  const [assignments, setAssignments] = useState<StudentAssignment[]>([])
  const [studentsLoading, setStudentsLoading] = useState(true)
  const [studentEmailInput, setStudentEmailInput] = useState('')
  const [assignError, setAssignError] = useState<string | null>(null)
  const [assigning, setAssigning] = useState(false)

  const [showCreate, setShowCreate] = useState(false)
  const defaults = getDefaultDateTimeInputs()
  const [title, setTitle] = useState('')
  const [topic, setTopic] = useState('')
  const [selectedStudentId, setSelectedStudentId] = useState('')
  const [scheduleDate, setScheduleDate] = useState(defaults.date)
  const [scheduleTime, setScheduleTime] = useState(defaults.time)
  const [durationMinutes, setDurationMinutes] = useState(60)
  const [formError, setFormError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const [endingId, setEndingId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const loadAssignments = useCallback(async () => {
    setStudentsLoading(true)
    setAssignError(null)
    try {
      const data = await studentsApi.list(accessToken)
      setAssignments(data.assignments)
      setSelectedStudentId((prev) => {
        if (prev && data.assignments.some((a) => a.student.id === prev)) return prev
        return data.assignments[0]?.student.id ?? ''
      })
    } catch (err) {
      setAssignError(
        err instanceof Error ? err.message : 'Unable to load assigned students.'
      )
    } finally {
      setStudentsLoading(false)
    }
  }, [accessToken])

  useEffect(() => {
    void loadAssignments()
  }, [loadAssignments])

  async function handleAssignStudent(e: FormEvent) {
    e.preventDefault()
    setAssignError(null)
    if (!studentEmailInput.trim()) {
      setAssignError('Enter a registered student email address.')
      return
    }
    setAssigning(true)
    try {
      await studentsApi.assign(accessToken, studentEmailInput.trim())
      setStudentEmailInput('')
      await loadAssignments()
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Unable to assign student.')
    } finally {
      setAssigning(false)
    }
  }

  async function handleRemoveStudent(studentId: string) {
    try {
      await studentsApi.remove(accessToken, studentId)
      await loadAssignments()
    } catch {
      // Ignore transient error
    }
  }

  async function handleCreateSession(e: FormEvent) {
    e.preventDefault()
    setFormError(null)

    if (!title.trim()) {
      setFormError('Please provide a session title.')
      return
    }
    if (!selectedStudentId) {
      setFormError('Please assign and select a student first.')
      return
    }
    if (!scheduleDate || !scheduleTime) {
      setFormError('Please select a date and start time.')
      return
    }

    const scheduledStart = new Date(`${scheduleDate}T${scheduleTime}:00`)
    if (Number.isNaN(scheduledStart.getTime())) {
      setFormError('Invalid date or start time.')
      return
    }

    setCreating(true)
    try {
      await sessionsApi.create(accessToken, {
        title: title.trim(),
        topic: topic.trim() || undefined,
        studentId: selectedStudentId,
        scheduledStartAt: scheduledStart.toISOString(),
        durationMinutes,
      })
      setTitle('')
      setTopic('')
      setShowCreate(false)
      await onSessionsChanged()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to schedule session.')
    } finally {
      setCreating(false)
    }
  }

  async function handleEndSession(sessionId: string) {
    setEndingId(sessionId)
    try {
      await sessionsApi.endSession(accessToken, sessionId)
      await onSessionsChanged()
    } catch {
      // Handled on refresh
    } finally {
      setEndingId(null)
    }
  }

  async function handleCopyInvite(session: MentorshipSession) {
    if (!session.invite_token) return
    const inviteLink = `${window.location.origin}/dashboard?invite=${encodeURIComponent(
      session.invite_token
    )}`
    try {
      await navigator.clipboard.writeText(inviteLink)
      setCopiedId(session.id)
      setTimeout(() => setCopiedId((prev) => (prev === session.id ? null : prev)), 2000)
    } catch {
      // Clipboard blocked
    }
  }

  return (
    <div className="space-y-6">
      <div className="relative flex flex-col justify-between gap-4 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#0b1b32]/90 via-[#0a1628]/90 to-[#111c36]/90 p-7 shadow-[0_20px_50px_rgba(2,8,20,0.45)] sm:flex-row sm:items-center">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#2ef2c5]/10 blur-3xl" />
        <div className="relative">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#2ef2c5]">
            Mentor Workspace
          </p>
          <h1 className="font-display mt-1.5 text-3xl font-semibold tracking-tight text-white">
            Welcome back, <span className="italic text-[#b8f3e6]">{profile.full_name}</span>
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Assign students, schedule time-bound 1-to-1 coding sessions, and share private links.
          </p>
        </div>

        <Button
          onClick={() => {
            const next = getDefaultDateTimeInputs()
            setScheduleDate(next.date)
            setScheduleTime(next.time)
            setShowCreate((prev) => !prev)
          }}
        >
          {showCreate ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {showCreate ? 'Cancel' : 'Schedule Session'}
        </Button>
      </div>

      {/* Assigned Students Panel */}
      <Card className="p-6">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">
              Assigned Students ({assignments.length})
            </h2>
            <p className="text-xs text-slate-400">
              You can schedule private 1-to-1 sessions with any student assigned to you.
            </p>
          </div>

          <form
            onSubmit={handleAssignStudent}
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
            noValidate
          >
            <div className="w-full sm:w-64">
              <Input
                label="Assign Student by Email"
                type="email"
                placeholder="student@example.com"
                value={studentEmailInput}
                onChange={(e) => setStudentEmailInput(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary" loading={assigning}>
              <UserPlus className="h-4 w-4" />
              Assign
            </Button>
          </form>
        </div>

        {assignError && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{assignError}</span>
          </div>
        )}

        <div className="mt-4">
          {studentsLoading ? (
            <p className="text-xs text-slate-400">Loading assigned students...</p>
          ) : assignments.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
              No students assigned yet. Add a registered student&apos;s email above to start scheduling sessions.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {assignments.map((item) => (
                <div
                  key={item.id}
                  className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-[#081324]/90 px-3.5 py-1.5 text-xs"
                >
                  <span className="font-medium text-slate-100">
                    {item.student.full_name}
                  </span>
                  <span className="text-slate-400">({item.student.email})</span>
                  <button
                    type="button"
                    onClick={() => void handleRemoveStudent(item.student.id)}
                    className="ml-1 text-slate-500 transition-colors hover:text-rose-400 cursor-pointer"
                    title="Remove student assignment"
                    aria-label={`Remove ${item.student.full_name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Schedule Session Form */}
      {showCreate && (
        <Card className="p-6">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-100">
              Schedule Time-Bound 1-to-1 Session
            </h2>
            <p className="text-xs text-slate-400">
              Access is enforced server-side for the scheduled window and assigned student only.
            </p>
          </div>

          <form onSubmit={handleCreateSession} className="space-y-4" noValidate>
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Session Title"
                placeholder="e.g. Async/Await & Promises Deep Dive"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />

              <div className="space-y-1.5">
                <label
                  htmlFor="assigned-student-select"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-300"
                >
                  Assigned Student
                </label>
                <select
                  id="assigned-student-select"
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="w-full rounded-xl border border-white/12 bg-[#081324]/90 px-4 py-2.5 text-sm text-slate-100 focus:border-[#2ef2c5] focus:outline-none focus:ring-2 focus:ring-[#2ef2c5]/25"
                >
                  {assignments.length === 0 ? (
                    <option value="">No assigned students available</option>
                  ) : (
                    assignments.map((a) => (
                      <option key={a.student.id} value={a.student.id}>
                        {a.student.full_name} ({a.student.email})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Input
                label="Date"
                type="date"
                value={scheduleDate}
                onChange={(e) => setScheduleDate(e.target.value)}
                required
              />
              <Input
                label="Start Time"
                type="time"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                required
              />
              <div className="space-y-1.5">
                <label
                  htmlFor="session-duration"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-300"
                >
                  Duration
                </label>
                <select
                  id="session-duration"
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full rounded-xl border border-white/12 bg-[#081324]/90 px-4 py-2.5 text-sm text-slate-100 focus:border-[#2ef2c5] focus:outline-none focus:ring-2 focus:ring-[#2ef2c5]/25"
                >
                  <option value={15}>15 minutes</option>
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                  <option value={60}>60 minutes</option>
                  <option value={90}>90 minutes</option>
                  <option value={120}>120 minutes</option>
                </select>
              </div>
            </div>

            <Input
              label="Topic / Agenda (Optional)"
              placeholder="e.g. Debugging event loop & error handling"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowCreate(false)}
              >
                Cancel
              </Button>
              <Button type="submit" loading={creating} disabled={assignments.length === 0}>
                Schedule Private Session
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Sessions List */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Scheduled Sessions ({sessions.length})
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
            Loading your sessions...
          </Card>
        ) : sessions.length === 0 ? (
          <Card className="flex flex-col items-center justify-center p-10 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-800 text-slate-400">
              <Users className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-medium text-slate-200">
              No mentorship sessions scheduled
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              Assign a student above, then click &ldquo;Schedule Session&rdquo; to create a time-bound 1-to-1 workspace.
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
                      Student:{' '}
                      <strong className="font-medium text-slate-200">
                        {session.student?.full_name || 'Assigned Student'}
                      </strong>{' '}
                      ({session.student?.email})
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

                  {session.invite_token && session.status !== 'ended' && (
                    <div className="pt-1">
                      <span className="inline-flex items-center gap-2 rounded bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-300 ring-1 ring-slate-800">
                        Invite code: {session.invite_token}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {session.invite_token && session.status !== 'ended' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleCopyInvite(session)}
                    >
                      {copiedId === session.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copied Link
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy Invite
                        </>
                      )}
                    </Button>
                  )}

                  {session.status !== 'ended' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={endingId === session.id}
                      onClick={() => void handleEndSession(session.id)}
                    >
                      <StopCircle className="h-3.5 w-3.5 text-rose-400" />
                      End
                    </Button>
                  )}

                  <Button
                    size="sm"
                    onClick={() => navigate(`/session/${session.id}`)}
                  >
                    Open Workspace
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
