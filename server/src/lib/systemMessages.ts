import { supabaseAdmin } from './supabase'

export interface PersistedMessage {
  id: string
  session_id: string
  sender_id: string | null
  message_type: 'text' | 'snippet' | 'system'
  content: string
  snippet_id: string | null
  system_event: string | null
  created_at: string
  sender?: {
    id: string
    full_name: string
    email: string
    role: 'mentor' | 'student'
  } | null
  snippet?: {
    id: string
    title: string
    language: 'javascript' | 'python'
    content: string
    created_at: string
  } | null
}

export async function createSystemMessage(
  sessionId: string,
  systemEvent: string,
  content: string
): Promise<PersistedMessage | null> {
  if (!supabaseAdmin) return null

  const { data, error } = await supabaseAdmin
    .from('session_messages')
    .insert({
      session_id: sessionId,
      sender_id: null,
      message_type: 'system',
      content,
      system_event: systemEvent,
    })
    .select(
      'id, session_id, sender_id, message_type, content, snippet_id, system_event, created_at'
    )
    .single()

  if (error || !data) {
    return null
  }

  return data as PersistedMessage
}
