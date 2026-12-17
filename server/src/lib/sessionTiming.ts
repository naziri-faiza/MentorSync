export interface SessionTimingInput {
  status: 'pending' | 'active' | 'ended'
  scheduled_start_at: string
  scheduled_end_at: string
}

export interface SessionWindowEvaluation {
  allowed: boolean
  reason?: 'ended' | 'expired' | 'not_started'
  message?: string
  remainingSeconds: number
}

export function computeScheduledEnd(startIso: string, durationMinutes: number): Date {
  const start = new Date(startIso)
  return new Date(start.getTime() + durationMinutes * 60_000)
}

export function evaluateSessionWindow(
  session: SessionTimingInput,
  now: Date = new Date()
): SessionWindowEvaluation {
  const startMs = new Date(session.scheduled_start_at).getTime()
  const endMs = new Date(session.scheduled_end_at).getTime()
  const nowMs = now.getTime()

  if (session.status === 'ended') {
    return {
      allowed: false,
      reason: 'ended',
      message: 'This mentorship session has ended.',
      remainingSeconds: 0,
    }
  }

  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return {
      allowed: false,
      reason: 'expired',
      message: 'Session schedule is invalid.',
      remainingSeconds: 0,
    }
  }

  if (nowMs >= endMs) {
    return {
      allowed: false,
      reason: 'expired',
      message: 'This session has expired and is now closed.',
      remainingSeconds: 0,
    }
  }

  if (nowMs < startMs) {
    return {
      allowed: false,
      reason: 'not_started',
      message: `This session has not started yet. Scheduled start: ${new Date(startMs).toLocaleString()}.`,
      remainingSeconds: Math.max(0, Math.floor((endMs - nowMs) / 1000)),
    }
  }

  return {
    allowed: true,
    remainingSeconds: Math.max(0, Math.floor((endMs - nowMs) / 1000)),
  }
}
