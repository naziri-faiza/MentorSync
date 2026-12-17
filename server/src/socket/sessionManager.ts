import type { Server, Socket } from 'socket.io'
import * as Y from 'yjs'
import { supabaseAdmin } from '../lib/supabase'
import { evaluateSessionWindow } from '../lib/sessionTiming'
import { createSystemMessage } from '../lib/systemMessages'
import type { AuthenticatedUser } from '../middleware/auth'

interface ActiveRoom {
  sessionId: string
  mentorId: string
  studentId: string
  scheduledStartAt: string
  scheduledEndAt: string
  status: 'pending' | 'active' | 'ended'
  language: 'javascript' | 'python'
  doc: Y.Doc
  socketsByUser: Map<string, Socket>
  snapshotTimer: NodeJS.Timeout | null
  expiryTimer: NodeJS.Timeout | null
  dirty: boolean
}

const rooms = new Map<string, ActiveRoom>()

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

async function flushSnapshot(room: ActiveRoom): Promise<void> {
  if (!supabaseAdmin || !room.dirty) return
  room.dirty = false
  const content = room.doc.getText('codemirror').toString()
  await supabaseAdmin
    .from('sessions')
    .update({
      code_snapshot: content,
      snapshot_updated_at: new Date().toISOString(),
    })
    .eq('id', room.sessionId)
}

function scheduleSnapshotSave(room: ActiveRoom): void {
  room.dirty = true
  if (room.snapshotTimer) return
  room.snapshotTimer = setTimeout(() => {
    room.snapshotTimer = null
    void flushSnapshot(room)
  }, 2500)
}

async function expireRoom(io: Server, room: ActiveRoom): Promise<void> {
  if (room.status === 'ended') return
  room.status = 'ended'

  if (room.snapshotTimer) {
    clearTimeout(room.snapshotTimer)
    room.snapshotTimer = null
  }
  await flushSnapshot(room)

  if (supabaseAdmin) {
    await supabaseAdmin
      .from('sessions')
      .update({
        status: 'ended',
        ended_at: new Date().toISOString(),
      })
      .eq('id', room.sessionId)
  }

  const sysMsg = await createSystemMessage(
    room.sessionId,
    'expired',
    'Session time limit reached. Editing and calling are now closed.'
  )
  if (sysMsg) {
    io.to(`session:${room.sessionId}`).emit('chat:message', sysMsg)
  }

  io.to(`session:${room.sessionId}`).emit('session:expired', {
    sessionId: room.sessionId,
    endedAt: new Date().toISOString(),
  })

  for (const sock of room.socketsByUser.values()) {
    await sock.leave(`session:${room.sessionId}`)
    sock.data.activeSessionId = undefined
  }
  room.socketsByUser.clear()
  room.doc.destroy()
  rooms.delete(room.sessionId)
}

function scheduleExpiryTimer(io: Server, room: ActiveRoom): void {
  if (room.expiryTimer) {
    clearTimeout(room.expiryTimer)
  }
  const msRemaining = new Date(room.scheduledEndAt).getTime() - Date.now()
  if (msRemaining <= 0) {
    void expireRoom(io, room)
    return
  }
  // Cap single setTimeout to 24h; sessions max out at 240 min
  room.expiryTimer = setTimeout(() => {
    void expireRoom(io, room)
  }, msRemaining)
}

function getParticipantPresence(room: ActiveRoom) {
  return Array.from(room.socketsByUser.entries()).map(([userId, sock]) => {
    const u = sock.data.user as AuthenticatedUser
    return {
      userId,
      fullName: u.fullName,
      role: u.role,
    }
  })
}

export function registerSessionHandlers(io: Server): void {
  io.on('connection', (socket) => {
    const user = socket.data.user as AuthenticatedUser | undefined
    if (!user) {
      socket.disconnect(true)
      return
    }

    socket.on(
      'session:join',
      async (
        sessionId: unknown,
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        if (!supabaseAdmin || typeof sessionId !== 'string' || !UUID_REGEX.test(sessionId)) {
          ack?.({ ok: false, error: 'Invalid session ID.' })
          return
        }

        const { data: session, error } = await supabaseAdmin
          .from('sessions')
          .select(
            'id, mentor_id, assigned_student_id, status, scheduled_start_at, scheduled_end_at, language, code_snapshot'
          )
          .eq('id', sessionId)
          .single()

        if (error || !session) {
          ack?.({ ok: false, error: 'Session not found.' })
          return
        }

        const isMentor = session.mentor_id === user.userId
        const isStudent = session.assigned_student_id === user.userId
        if (!isMentor && !isStudent) {
          ack?.({ ok: false, error: 'You are not authorized for this 1-to-1 session.' })
          return
        }

        const windowEval = evaluateSessionWindow({
          status: session.status as 'pending' | 'active' | 'ended',
          scheduled_start_at: session.scheduled_start_at as string,
          scheduled_end_at: session.scheduled_end_at as string,
        })

        if (!windowEval.allowed) {
          if (windowEval.reason === 'expired' && session.status !== 'ended') {
            await supabaseAdmin
              .from('sessions')
              .update({ status: 'ended', ended_at: new Date().toISOString() })
              .eq('id', sessionId)
          }
          ack?.({ ok: false, error: windowEval.message ?? 'Session is not open.' })
          return
        }

        let room = rooms.get(sessionId)
        if (!room) {
          const doc = new Y.Doc()
          if (typeof session.code_snapshot === 'string' && session.code_snapshot.length > 0) {
            doc.getText('codemirror').insert(0, session.code_snapshot)
          }
          room = {
            sessionId,
            mentorId: session.mentor_id as string,
            studentId: session.assigned_student_id as string,
            scheduledStartAt: session.scheduled_start_at as string,
            scheduledEndAt: session.scheduled_end_at as string,
            status: session.status as 'pending' | 'active' | 'ended',
            language: session.language === 'python' ? 'python' : 'javascript',
            doc,
            socketsByUser: new Map(),
            snapshotTimer: null,
            expiryTimer: null,
            dirty: false,
          }
          rooms.set(sessionId, room)
          scheduleExpiryTimer(io, room)
        }

        // Enforce strictly at most 1 active connection per participant (and max 2 total)
        const existingUserSocket = room.socketsByUser.get(user.userId)
        if (existingUserSocket && existingUserSocket.id !== socket.id) {
          existingUserSocket.emit('session:replaced', {
            reason: 'Connected from another window.',
          })
          await existingUserSocket.leave(`session:${sessionId}`)
          existingUserSocket.data.activeSessionId = undefined
        }

        if (!room.socketsByUser.has(user.userId) && room.socketsByUser.size >= 2) {
          ack?.({ ok: false, error: 'This 1-to-1 session already has 2 participants.' })
          return
        }

        // Activate pending session when a participant enters during the scheduled window
        if (room.status === 'pending') {
          const nowIso = new Date().toISOString()
          room.status = 'active'
          await supabaseAdmin
            .from('sessions')
            .update({
              status: 'active',
              started_at: nowIso,
              ...(isStudent ? { student_joined_at: nowIso } : {}),
            })
            .eq('id', sessionId)
        }

        room.socketsByUser.set(user.userId, socket)
        socket.data.activeSessionId = sessionId
        await socket.join(`session:${sessionId}`)

        // Send full Yjs state + authoritative session state to joining client
        const stateUpdate = Array.from(Y.encodeStateAsUpdate(room.doc))
        socket.emit('yjs:sync', { update: stateUpdate })

        const participants = getParticipantPresence(room)
        socket.emit('session:state', {
          sessionId,
          status: room.status,
          language: room.language,
          scheduledEndAt: room.scheduledEndAt,
          serverTime: new Date().toISOString(),
          participants,
        })

        // Notify peer & persist authoritative system message
        socket.to(`session:${sessionId}`).emit('peer:joined', {
          userId: user.userId,
          fullName: user.fullName,
          role: user.role,
          participants,
        })

        const sysMsg = await createSystemMessage(
          sessionId,
          'joined',
          `${user.fullName} (${user.role}) joined the session.`
        )
        if (sysMsg) {
          io.to(`session:${sessionId}`).emit('chat:message', sysMsg)
        }

        ack?.({ ok: true })
      }
    )

    // Yjs document update
    socket.on('yjs:update', (payload: { update?: unknown }) => {
      const sessionId = socket.data.activeSessionId as string | undefined
      if (!sessionId) return
      const room = rooms.get(sessionId)
      if (!room || room.socketsByUser.get(user.userId)?.id !== socket.id) return

      const windowEval = evaluateSessionWindow({
        status: room.status,
        scheduled_start_at: room.scheduledStartAt,
        scheduled_end_at: room.scheduledEndAt,
      })
      if (!windowEval.allowed) {
        void expireRoom(io, room)
        return
      }

      if (!Array.isArray(payload?.update)) return
      try {
        const bytes = new Uint8Array(payload.update)
        Y.applyUpdate(room.doc, bytes, socket.id)
        scheduleSnapshotSave(room)
        socket.to(`session:${sessionId}`).emit('yjs:update', {
          update: payload.update,
        })
      } catch {
        // Ignore malformed binary update
      }
    })

    // Yjs awareness (cursor positions & selections)
    socket.on('yjs:awareness', (payload: { update?: unknown }) => {
      const sessionId = socket.data.activeSessionId as string | undefined
      if (!sessionId) return
      const room = rooms.get(sessionId)
      if (!room || room.socketsByUser.get(user.userId)?.id !== socket.id) return
      if (!Array.isArray(payload?.update)) return
      socket.to(`session:${sessionId}`).emit('yjs:awareness', {
        update: payload.update,
      })
    })

    // Language switch
    socket.on(
      'editor:language',
      async (
        payload: { language?: unknown },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const sessionId = socket.data.activeSessionId as string | undefined
        if (!sessionId || !supabaseAdmin) {
          ack?.({ ok: false, error: 'Not in an active session.' })
          return
        }
        const room = rooms.get(sessionId)
        if (!room || room.socketsByUser.get(user.userId)?.id !== socket.id) {
          ack?.({ ok: false, error: 'Unauthorized.' })
          return
        }

        const nextLang =
          payload?.language === 'python'
            ? 'python'
            : payload?.language === 'javascript'
              ? 'javascript'
              : null
        if (!nextLang) {
          ack?.({ ok: false, error: 'Unsupported language.' })
          return
        }

        if (room.language === nextLang) {
          ack?.({ ok: true })
          return
        }

        room.language = nextLang
        await supabaseAdmin
          .from('sessions')
          .update({ language: nextLang })
          .eq('id', sessionId)

        io.to(`session:${sessionId}`).emit('editor:language', {
          language: nextLang,
          changedBy: user.fullName,
        })

        const label = nextLang === 'python' ? 'Python' : 'JavaScript'
        const sysMsg = await createSystemMessage(
          sessionId,
          'language_changed',
          `${user.fullName} switched the editor language to ${label}.`
        )
        if (sysMsg) {
          io.to(`session:${sessionId}`).emit('chat:message', sysMsg)
        }

        ack?.({ ok: true })
      }
    )

    // Persistent chat message
    socket.on(
      'chat:send',
      async (
        payload: { content?: unknown },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const sessionId = socket.data.activeSessionId as string | undefined
        if (!sessionId || !supabaseAdmin) {
          ack?.({ ok: false, error: 'Not in an active session.' })
          return
        }
        const room = rooms.get(sessionId)
        if (!room || room.socketsByUser.get(user.userId)?.id !== socket.id) {
          ack?.({ ok: false, error: 'Unauthorized.' })
          return
        }

        const content = typeof payload?.content === 'string' ? payload.content.trim() : ''
        if (!content || content.length > 5000) {
          ack?.({ ok: false, error: 'Message must be 1-5000 characters.' })
          return
        }

        const { data: saved, error } = await supabaseAdmin
          .from('session_messages')
          .insert({
            session_id: sessionId,
            sender_id: user.userId,
            message_type: 'text',
            content,
          })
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
            sender:profiles!session_messages_sender_id_fkey(id, full_name, email, role)
          `
          )
          .single()

        if (error || !saved) {
          ack?.({ ok: false, error: 'Failed to send message.' })
          return
        }

        io.to(`session:${sessionId}`).emit('chat:message', saved)
        ack?.({ ok: true })
      }
    )

    // Share saved code snippet into chat
    socket.on(
      'snippet:share',
      async (
        payload: { snippetId?: unknown },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const sessionId = socket.data.activeSessionId as string | undefined
        if (!sessionId || !supabaseAdmin) {
          ack?.({ ok: false, error: 'Not in an active session.' })
          return
        }
        const room = rooms.get(sessionId)
        if (!room || room.socketsByUser.get(user.userId)?.id !== socket.id) {
          ack?.({ ok: false, error: 'Unauthorized.' })
          return
        }

        const snippetId =
          typeof payload?.snippetId === 'string' ? payload.snippetId.trim() : ''
        if (!UUID_REGEX.test(snippetId)) {
          ack?.({ ok: false, error: 'Invalid snippet ID.' })
          return
        }

        const { data: snippet, error: snippetError } = await supabaseAdmin
          .from('code_snippets')
          .select('id, title, language')
          .eq('id', snippetId)
          .eq('session_id', sessionId)
          .single()

        if (snippetError || !snippet) {
          ack?.({ ok: false, error: 'Snippet not found in this session.' })
          return
        }

        const { data: saved, error } = await supabaseAdmin
          .from('session_messages')
          .insert({
            session_id: sessionId,
            sender_id: user.userId,
            message_type: 'snippet',
            content: `Shared snippet: ${snippet.title}`,
            snippet_id: snippet.id,
          })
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
          .single()

        if (error || !saved) {
          ack?.({ ok: false, error: 'Failed to share snippet.' })
          return
        }

        io.to(`session:${sessionId}`).emit('chat:message', saved)
        ack?.({ ok: true })
      }
    )

    // WebRTC signaling relay (1-to-1 only)
    socket.on('webrtc:offer', (payload: { sdp?: unknown }) => {
      const sessionId = socket.data.activeSessionId as string | undefined
      if (!sessionId) return
      const room = rooms.get(sessionId)
      if (!room || room.socketsByUser.get(user.userId)?.id !== socket.id) return
      socket.to(`session:${sessionId}`).emit('webrtc:offer', {
        sdp: payload?.sdp,
        fromUserId: user.userId,
      })
    })

    socket.on('webrtc:answer', (payload: { sdp?: unknown }) => {
      const sessionId = socket.data.activeSessionId as string | undefined
      if (!sessionId) return
      const room = rooms.get(sessionId)
      if (!room || room.socketsByUser.get(user.userId)?.id !== socket.id) return
      socket.to(`session:${sessionId}`).emit('webrtc:answer', {
        sdp: payload?.sdp,
        fromUserId: user.userId,
      })
    })

    socket.on('webrtc:ice-candidate', (payload: { candidate?: unknown }) => {
      const sessionId = socket.data.activeSessionId as string | undefined
      if (!sessionId) return
      const room = rooms.get(sessionId)
      if (!room || room.socketsByUser.get(user.userId)?.id !== socket.id) return
      socket.to(`session:${sessionId}`).emit('webrtc:ice-candidate', {
        candidate: payload?.candidate,
        fromUserId: user.userId,
      })
    })

    async function handleLeave() {
      const sessionId = socket.data.activeSessionId as string | undefined
      if (!sessionId) return
      socket.data.activeSessionId = undefined

      const room = rooms.get(sessionId)
      if (!room) return

      if (room.socketsByUser.get(user!.userId)?.id === socket.id) {
        room.socketsByUser.delete(user!.userId)
        await socket.leave(`session:${sessionId}`)

        const participants = getParticipantPresence(room)
        socket.to(`session:${sessionId}`).emit('peer:left', {
          userId: user!.userId,
          fullName: user!.fullName,
          participants,
        })

        const sysMsg = await createSystemMessage(
          sessionId,
          'left',
          `${user!.fullName} left the session.`
        )
        if (sysMsg) {
          io.to(`session:${sessionId}`).emit('chat:message', sysMsg)
        }

        if (room.socketsByUser.size === 0) {
          if (room.snapshotTimer) {
            clearTimeout(room.snapshotTimer)
            room.snapshotTimer = null
          }
          if (room.expiryTimer) {
            clearTimeout(room.expiryTimer)
            room.expiryTimer = null
          }
          await flushSnapshot(room)
          room.doc.destroy()
          rooms.delete(sessionId)
        }
      }
    }

    socket.on('session:leave', () => {
      void handleLeave()
    })

    socket.on('disconnect', () => {
      void handleLeave()
    })
  })
}
