export type UserRole = 'mentor' | 'student'

export type SessionStatus = 'pending' | 'active' | 'ended'

export type EditorLanguage = 'javascript' | 'python'

export interface Profile {
  id: string
  full_name: string
  email: string
  role: UserRole
  created_at: string
  updated_at: string
}

export interface SessionParticipant {
  id: string
  full_name: string
  email: string
  role: UserRole
}

export interface StudentAssignment {
  id: string
  created_at: string
  student: SessionParticipant
}

export interface MentorshipSession {
  id: string
  title: string
  topic: string | null
  mentor_id: string
  assigned_student_id: string
  status: SessionStatus
  invite_token?: string
  scheduled_start_at: string
  duration_minutes: number
  scheduled_end_at: string
  language: EditorLanguage
  code_snapshot: string
  snapshot_updated_at: string | null
  student_joined_at: string | null
  started_at: string | null
  ended_at: string | null
  created_at: string
  updated_at: string
  mentor?: SessionParticipant
  student?: SessionParticipant
}

export interface SessionWindowEvaluation {
  allowed: boolean
  reason?: 'ended' | 'expired' | 'not_started'
  message?: string
  remainingSeconds: number
}

export interface CreateSessionPayload {
  title: string
  topic?: string
  studentId: string
  scheduledStartAt: string
  durationMinutes: number
}

export interface CodeSnippet {
  id: string
  session_id: string
  creator_id: string
  title: string
  language: EditorLanguage
  content: string
  created_at: string
  creator?: {
    id: string
    full_name: string
    role: UserRole
  }
}

export interface SessionMessage {
  id: string
  session_id: string
  sender_id: string | null
  message_type: 'text' | 'snippet' | 'system'
  content: string
  snippet_id: string | null
  system_event: string | null
  created_at: string
  sender?: SessionParticipant | null
  snippet?: {
    id: string
    title: string
    language: EditorLanguage
    content: string
    created_at: string
  } | null
}
