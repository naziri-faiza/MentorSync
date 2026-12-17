import crypto from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import { supabaseAdmin } from '../lib/supabase'
import { computeScheduledEnd, evaluateSessionWindow } from '../lib/sessionTiming'
import { createSystemMessage } from '../lib/systemMessages'
import { requireAuth } from '../middleware/auth'

const router = Router()

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const SESSION_SELECT = `
  id,
  title,
  topic,
  mentor_id,
  assigned_student_id,
  status,
  invite_token,
  scheduled_start_at,
  duration_minutes,
  scheduled_end_at,
  language,
  code_snapshot,
  snapshot_updated_at,
  student_joined_at,
  started_at,
  ended_at,
  created_at,
  updated_at,
  mentor:profiles!sessions_mentor_id_fkey(id, full_name, email, role),
  student:profiles!sessions_assigned_student_id_fkey(id, full_name, email, role)
`

export interface SessionRow {
  id: string
  title: string
  topic: string | null
  mentor_id: string
  assigned_student_id: string
  status: 'pending' | 'active' | 'ended'
  invite_token?: string
  scheduled_start_at: string
  duration_minutes: number
  scheduled_end_at: string
  language: 'javascript' | 'python'
  code_snapshot: string
  snapshot_updated_at: string | null
  student_joined_at: string | null
  started_at: string | null
  ended_at: string | null
  created_at: string
  updated_at: string
  mentor?: unknown
  student?: unknown
}

function sanitizeSessionForUser(session: SessionRow, userId: string): SessionRow {
  if (session.mentor_id === userId) {
    return session
  }
  const { invite_token: _omitted, ...withoutToken } = session
  return withoutToken
}

async function expireSessionIfNeeded(session: SessionRow): Promise<SessionRow> {
  if (session.status === 'ended') return session
  const evaluation = evaluateSessionWindow(session)
  if (evaluation.reason !== 'expired') return session
  if (!supabaseAdmin) return session

  const nowIso = new Date().toISOString()
  const { data: updated } = await supabaseAdmin
    .from('sessions')
    .update({ status: 'ended', ended_at: nowIso })
    .eq('id', session.id)
    .select(SESSION_SELECT)
    .single()

  await createSystemMessage(
    session.id,
    'expired',
    'Session time limit reached. The session has ended.'
  )

  return (updated as SessionRow | null) ?? { ...session, status: 'ended', ended_at: nowIso }
}

async function loadAuthorizedSession(
  sessionId: string,
  userId: string
): Promise<{ session?: SessionRow; statusCode?: number; error?: string }> {
  if (!supabaseAdmin) {
    return { statusCode: 503, error: 'Server unavailable.' }
  }
  if (!UUID_REGEX.test(sessionId)) {
    return { statusCode: 400, error: 'Invalid session ID format.' }
  }

  const { data, error } = await supabaseAdmin
    .from('sessions')
    .select(SESSION_SELECT)
    .eq('id', sessionId)
    .single()

  if (error || !data) {
    return { statusCode: 404, error: 'Session not found.' }
  }

  const rawSession = data as SessionRow
  const isParticipant =
    rawSession.mentor_id === userId || rawSession.assigned_student_id === userId

  if (!isParticipant) {
    return { statusCode: 403, error: 'You are not authorized to access this session.' }
  }

  const session = await expireSessionIfNeeded(rawSession)
  return { session }
}

router.use(requireAuth)

// GET /api/sessions - List sessions owned by mentor or assigned to student
router.get('/', async (req: Request, res: Response): Promise<void> => {
  if (!supabaseAdmin || !req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  const { userId, role } = req.auth
  const filterColumn = role === 'mentor' ? 'mentor_id' : 'assigned_student_id'

  const { data, error } = await supabaseAdmin
    .from('sessions')
    .select(SESSION_SELECT)
    .eq(filterColumn, userId)
    .order('scheduled_start_at', { ascending: false })

  if (error) {
    res.status(500).json({ error: 'Failed to load sessions.' })
    return
  }

  const rawSessions = (data ?? []) as SessionRow[]
  const resolved = await Promise.all(rawSessions.map((s) => expireSessionIfNeeded(s)))
  const sessions = resolved.map((s) => sanitizeSessionForUser(s, userId))

  res.json({ sessions, serverTime: new Date().toISOString() })
})

// GET /api/sessions/:sessionId - Authorize and return a single session with server time
router.get('/:sessionId', async (req: Request, res: Response): Promise<void> => {
  if (!req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  const sessionId = String(req.params.sessionId ?? '')
  const result = await loadAuthorizedSession(sessionId, req.auth.userId)
  if (!result.session) {
    res.status(result.statusCode ?? 403).json({ error: result.error })
    return
  }

  const windowEval = evaluateSessionWindow(result.session)
  res.json({
    session: sanitizeSessionForUser(result.session, req.auth.userId),
    serverTime: new Date().toISOString(),
    window: windowEval,
  })
})

// POST /api/sessions - Mentor schedules a private session with an assigned student
router.post('/', async (req: Request, res: Response): Promise<void> => {
  if (!supabaseAdmin || !req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  if (req.auth.role !== 'mentor') {
    res.status(403).json({ error: 'Only mentors can schedule mentorship sessions.' })
    return
  }

  const body = req.body as {
    title?: unknown
    topic?: unknown
    studentId?: unknown
    scheduledStartAt?: unknown
    durationMinutes?: unknown
  }

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const topic = typeof body.topic === 'string' ? body.topic.trim() : ''
  const studentId = typeof body.studentId === 'string' ? body.studentId.trim() : ''
  const scheduledStartRaw =
    typeof body.scheduledStartAt === 'string' ? body.scheduledStartAt.trim() : ''
  const durationMinutes = Number(body.durationMinutes)

  if (!title || title.length > 140) {
    res.status(400).json({ error: 'Session title must be between 1 and 140 characters.' })
    return
  }
  if (topic.length > 500) {
    res.status(400).json({ error: 'Topic must be 500 characters or fewer.' })
    return
  }
  if (!UUID_REGEX.test(studentId)) {
    res.status(400).json({ error: 'Please select a valid assigned student.' })
    return
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 240) {
    res.status(400).json({ error: 'Duration must be between 15 and 240 minutes.' })
    return
  }

  const startDate = scheduledStartRaw ? new Date(scheduledStartRaw) : new Date()
  if (Number.isNaN(startDate.getTime())) {
    res.status(400).json({ error: 'Invalid scheduled start date/time.' })
    return
  }
  // Reject scheduling more than 5 minutes in the past
  if (startDate.getTime() < Date.now() - 5 * 60_000) {
    res.status(400).json({ error: 'Scheduled start time cannot be in the past.' })
    return
  }

  // Verify the student is explicitly assigned to this mentor
  const { data: assignment, error: assignError } = await supabaseAdmin
    .from('mentor_students')
    .select('id')
    .eq('mentor_id', req.auth.userId)
    .eq('student_id', studentId)
    .maybeSingle()

  if (assignError || !assignment) {
    res.status(403).json({
      error: 'This student is not assigned to you. Assign them first before scheduling.',
    })
    return
  }

  const scheduledEnd = computeScheduledEnd(startDate.toISOString(), durationMinutes)
  const inviteToken = crypto.randomBytes(24).toString('base64url')

  const { data: created, error: insertError } = await supabaseAdmin
    .from('sessions')
    .insert({
      title,
      topic: topic || null,
      mentor_id: req.auth.userId,
      assigned_student_id: studentId,
      status: 'pending',
      invite_token: inviteToken,
      scheduled_start_at: startDate.toISOString(),
      duration_minutes: durationMinutes,
      scheduled_end_at: scheduledEnd.toISOString(),
      language: 'javascript',
      code_snapshot: '',
    })
    .select(SESSION_SELECT)
    .single()

  if (insertError || !created) {
    res.status(500).json({ error: 'Failed to schedule mentorship session.' })
    return
  }

  res.status(201).json({ session: created })
})

// POST /api/sessions/join - Assigned student redeems an invitation token
router.post('/join', async (req: Request, res: Response): Promise<void> => {
  if (!supabaseAdmin || !req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  if (req.auth.role !== 'student') {
    res.status(403).json({ error: 'Only students can redeem a session invitation.' })
    return
  }

  const body = req.body as { inviteToken?: unknown }
  const inviteToken =
    typeof body.inviteToken === 'string' ? body.inviteToken.trim() : ''

  if (!inviteToken || inviteToken.length < 16) {
    res.status(400).json({ error: 'Invalid invitation token.' })
    return
  }

  const { data: existing, error: lookupError } = await supabaseAdmin
    .from('sessions')
    .select(SESSION_SELECT)
    .eq('invite_token', inviteToken)
    .single()

  if (lookupError || !existing) {
    res.status(404).json({ error: 'Invalid or expired invitation code.' })
    return
  }

  const session = await expireSessionIfNeeded(existing as SessionRow)

  if (session.assigned_student_id !== req.auth.userId) {
    res.status(403).json({
      error: 'This invitation belongs to a different student account.',
    })
    return
  }

  const windowEval = evaluateSessionWindow(session)
  if (!windowEval.allowed) {
    res.status(403).json({ error: windowEval.message ?? 'Session is not currently open.' })
    return
  }

  if (session.status === 'pending') {
    const now = new Date().toISOString()
    const { data: updated, error: updateError } = await supabaseAdmin
      .from('sessions')
      .update({
        status: 'active',
        student_joined_at: now,
        started_at: now,
      })
      .eq('id', session.id)
      .select(SESSION_SELECT)
      .single()

    if (updateError || !updated) {
      res.status(500).json({ error: 'Failed to activate session.' })
      return
    }

    res.json({ session: sanitizeSessionForUser(updated as SessionRow, req.auth.userId) })
    return
  }

  res.json({ session: sanitizeSessionForUser(session, req.auth.userId) })
})

// PATCH /api/sessions/:sessionId/end - Mentor ends a session
router.patch('/:sessionId/end', async (req: Request, res: Response): Promise<void> => {
  if (!supabaseAdmin || !req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  const sessionId = String(req.params.sessionId ?? '')
  if (!UUID_REGEX.test(sessionId)) {
    res.status(400).json({ error: 'Invalid session ID format.' })
    return
  }

  const { data: existing, error: lookupError } = await supabaseAdmin
    .from('sessions')
    .select('id, mentor_id, status')
    .eq('id', sessionId)
    .single()

  if (lookupError || !existing) {
    res.status(404).json({ error: 'Session not found.' })
    return
  }

  if (existing.mentor_id !== req.auth.userId) {
    res.status(403).json({ error: 'Only the session mentor can end this session.' })
    return
  }

  if (existing.status === 'ended') {
    res.status(400).json({ error: 'Session is already ended.' })
    return
  }

  const { data: updated, error: updateError } = await supabaseAdmin
    .from('sessions')
    .update({
      status: 'ended',
      ended_at: new Date().toISOString(),
    })
    .eq('id', sessionId)
    .select(SESSION_SELECT)
    .single()

  if (updateError || !updated) {
    res.status(500).json({ error: 'Failed to end session.' })
    return
  }

  await createSystemMessage(
    sessionId,
    'ended',
    `${req.auth.fullName} ended the session.`
  )

  res.json({ session: updated })
})

// GET /api/sessions/:sessionId/messages - Persistent chat & system messages
router.get('/:sessionId/messages', async (req: Request, res: Response): Promise<void> => {
  if (!supabaseAdmin || !req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  const sessionId = String(req.params.sessionId ?? '')
  const result = await loadAuthorizedSession(sessionId, req.auth.userId)
  if (!result.session) {
    res.status(result.statusCode ?? 403).json({ error: result.error })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('session_messages')
    .select(
      `
      id,
      session_id,
      sender_id,
      message_type,
      content,
      snippet_id,
      system_event,
      created_at,
      sender:profiles!session_messages_sender_id_fkey(id, full_name, email, role),
      snippet:code_snippets!session_messages_snippet_id_fkey(id, title, language, content, created_at)
    `
    )
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true })

  if (error) {
    res.status(500).json({ error: 'Failed to load session messages.' })
    return
  }

  res.json({ messages: data ?? [] })
})

// GET /api/sessions/:sessionId/snippets - Saved code snippets for this session
router.get('/:sessionId/snippets', async (req: Request, res: Response): Promise<void> => {
  if (!supabaseAdmin || !req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  const sessionId = String(req.params.sessionId ?? '')
  const result = await loadAuthorizedSession(sessionId, req.auth.userId)
  if (!result.session) {
    res.status(result.statusCode ?? 403).json({ error: result.error })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('code_snippets')
    .select(
      `
      id,
      session_id,
      creator_id,
      title,
      language,
      content,
      created_at,
      creator:profiles!code_snippets_creator_id_fkey(id, full_name, role)
    `
    )
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false })

  if (error) {
    res.status(500).json({ error: 'Failed to load code snippets.' })
    return
  }

  res.json({ snippets: data ?? [] })
})

// POST /api/sessions/:sessionId/snippets - Save a code snippet
router.post('/:sessionId/snippets', async (req: Request, res: Response): Promise<void> => {
  if (!supabaseAdmin || !req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  const sessionId = String(req.params.sessionId ?? '')
  const result = await loadAuthorizedSession(sessionId, req.auth.userId)
  if (!result.session) {
    res.status(result.statusCode ?? 403).json({ error: result.error })
    return
  }

  const windowEval = evaluateSessionWindow(result.session)
  if (!windowEval.allowed) {
    res.status(403).json({ error: windowEval.message ?? 'Session is closed.' })
    return
  }

  const body = req.body as { title?: unknown; language?: unknown; content?: unknown }
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const language = body.language === 'python' ? 'python' : body.language === 'javascript' ? 'javascript' : null
  const content = typeof body.content === 'string' ? body.content : ''

  if (!title || title.length > 120) {
    res.status(400).json({ error: 'Snippet title must be 1-120 characters.' })
    return
  }
  if (!language) {
    res.status(400).json({ error: 'Snippet language must be javascript or python.' })
    return
  }
  if (!content.trim() || content.length > 50000) {
    res.status(400).json({ error: 'Snippet content cannot be empty.' })
    return
  }

  const { data: created, error: insertError } = await supabaseAdmin
    .from('code_snippets')
    .insert({
      session_id: sessionId,
      creator_id: req.auth.userId,
      title,
      language,
      content,
    })
    .select(
      `
      id,
      session_id,
      creator_id,
      title,
      language,
      content,
      created_at,
      creator:profiles!code_snippets_creator_id_fkey(id, full_name, role)
    `
    )
    .single()

  if (insertError || !created) {
    res.status(500).json({ error: 'Failed to save snippet.' })
    return
  }

  res.status(201).json({ snippet: created })
})

// GET /api/sessions/:sessionId/ice-servers - Provide STUN/TURN config to authorized participants
router.get('/:sessionId/ice-servers', async (req: Request, res: Response): Promise<void> => {
  if (!req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  const sessionId = String(req.params.sessionId ?? '')
  const result = await loadAuthorizedSession(sessionId, req.auth.userId)
  if (!result.session) {
    res.status(result.statusCode ?? 403).json({ error: result.error })
    return
  }

  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: process.env.STUN_URL || 'stun:stun.l.google.com:19302' },
  ]

  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
      ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
    })
  }

  res.json({ iceServers })
})

export default router
