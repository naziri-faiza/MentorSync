import { Router, type Request, type Response } from 'express'
import { supabaseAdmin } from '../lib/supabase'
import { requireAuth } from '../middleware/auth'

const router = Router()

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

router.use(requireAuth)

// GET /api/students - Mentor lists their assigned students
router.get('/', async (req: Request, res: Response): Promise<void> => {
  if (!supabaseAdmin || !req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  if (req.auth.role !== 'mentor') {
    res.status(403).json({ error: 'Only mentors can view assigned students.' })
    return
  }

  const { data: rows, error } = await supabaseAdmin
    .from('mentor_students')
    .select('id, student_id, created_at')
    .eq('mentor_id', req.auth.userId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('[GET /api/students] mentor_students error:', error.message)
    res.status(500).json({ error: `Failed to load assigned students: ${error.message}` })
    return
  }

  const assignmentRows = (rows ?? []) as Array<{
    id: string
    student_id: string
    created_at: string
  }>

  if (assignmentRows.length === 0) {
    res.json({ assignments: [] })
    return
  }

  const studentIds = assignmentRows.map((r) => r.student_id)
  const { data: profiles, error: profilesError } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, email, role')
    .in('id', studentIds)

  if (profilesError) {
    console.error('[GET /api/students] profiles error:', profilesError.message)
    res.status(500).json({ error: `Failed to load student profiles: ${profilesError.message}` })
    return
  }

  const profileById = new Map(
    ((profiles ?? []) as Array<{ id: string; full_name: string; email: string; role: string }>).map(
      (p) => [p.id, p]
    )
  )

  const assignments = assignmentRows
    .map((r) => {
      const student = profileById.get(r.student_id)
      if (!student) return null
      return {
        id: r.id,
        created_at: r.created_at,
        student,
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)

  res.json({ assignments })
})

// POST /api/students - Mentor assigns a registered student by email
router.post('/', async (req: Request, res: Response): Promise<void> => {
  if (!supabaseAdmin || !req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  if (req.auth.role !== 'mentor') {
    res.status(403).json({ error: 'Only mentors can assign students.' })
    return
  }

  const body = req.body as { email?: unknown }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''

  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'A valid student email is required.' })
    return
  }

  const { data: studentProfile, error: lookupError } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, email, role')
    .eq('email', email)
    .single()

  if (lookupError || !studentProfile) {
    res.status(404).json({ error: 'No registered user found with that email.' })
    return
  }

  if (studentProfile.id === req.auth.userId) {
    res.status(400).json({ error: 'You cannot assign yourself as a student.' })
    return
  }

  if (studentProfile.role !== 'student') {
    res.status(400).json({ error: 'Only users with the student role can be assigned.' })
    return
  }

  const { data: existing } = await supabaseAdmin
    .from('mentor_students')
    .select('id')
    .eq('mentor_id', req.auth.userId)
    .eq('student_id', studentProfile.id)
    .maybeSingle()

  if (existing) {
    res.status(409).json({ error: 'This student is already assigned to you.' })
    return
  }

  const { data: created, error: insertError } = await supabaseAdmin
    .from('mentor_students')
    .insert({
      mentor_id: req.auth.userId,
      student_id: studentProfile.id,
    })
    .select('id, created_at')
    .single()

  if (insertError || !created) {
    console.error('[POST /api/students] insert error:', insertError?.message)
    res.status(500).json({ error: `Failed to assign student: ${insertError?.message ?? 'unknown error'}` })
    return
  }

  res.status(201).json({
    assignment: {
      id: created.id,
      created_at: created.created_at,
      student: studentProfile,
    },
  })
})

// DELETE /api/students/:studentId - Mentor removes a student assignment
router.delete('/:studentId', async (req: Request, res: Response): Promise<void> => {
  if (!supabaseAdmin || !req.auth) {
    res.status(503).json({ error: 'Server unavailable.' })
    return
  }

  if (req.auth.role !== 'mentor') {
    res.status(403).json({ error: 'Only mentors can remove student assignments.' })
    return
  }

  const studentId = String(req.params.studentId ?? '')
  if (!UUID_REGEX.test(studentId)) {
    res.status(400).json({ error: 'Invalid student ID.' })
    return
  }

  const { error } = await supabaseAdmin
    .from('mentor_students')
    .delete()
    .eq('mentor_id', req.auth.userId)
    .eq('student_id', studentId)

  if (error) {
    res.status(500).json({ error: 'Failed to remove student assignment.' })
    return
  }

  res.json({ ok: true })
})

export default router
