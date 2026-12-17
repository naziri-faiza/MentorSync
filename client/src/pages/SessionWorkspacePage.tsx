import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { io, type Socket } from 'socket.io-client'
import { AlertCircle, ArrowLeft, Clock, StopCircle, Wifi, WifiOff } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { sessionsApi } from '../lib/api'
import type {
  EditorLanguage,
  MentorshipSession,
  SessionMessage,
  SessionStatus,
} from '../types'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { CollaborativeEditor } from '../components/session/CollaborativeEditor'
import { SessionChat } from '../components/session/SessionChat'
import { VideoCallPanel } from '../components/session/VideoCallPanel'

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || ''

const statusTone: Record<SessionStatus, 'amber' | 'emerald' | 'neutral'> = {
  pending: 'amber',
  active: 'emerald',
  ended: 'neutral',
}

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds))
  const hrs = Math.floor(clamped / 3600)
  const mins = Math.floor((clamped % 3600) / 60)
  const secs = clamped % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`
}

export function SessionWorkspacePage() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const { session: authSession, profile } = useAuth()

  const [sessionData, setSessionData] = useState<MentorshipSession | null>(null)
  const [messages, setMessages] = useState<SessionMessage[]>([])
  const [language, setLanguage] = useState<EditorLanguage>('javascript')
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0)
  const [socket, setSocket] = useState<Socket | null>(null)
  const [socketConnected, setSocketConnected] = useState(false)
  const [peerPresent, setPeerPresent] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ending, setEnding] = useState(false)

  const serverOffsetMsRef = useRef<number>(0)
  const accessToken = authSession?.access_token ?? ''

  const loadWorkspace = useCallback(async () => {
    if (!sessionId || !accessToken) return
    setLoading(true)
    setError(null)

    try {
      const [{ session, serverTime, window: win }, { messages: initialMessages }] =
        await Promise.all([
          sessionsApi.getById(accessToken, sessionId),
          sessionsApi.getMessages(accessToken, sessionId),
        ])

      serverOffsetMsRef.current = new Date(serverTime).getTime() - Date.now()
      setSessionData(session)
      setLanguage(session.language)
      setMessages(initialMessages)
      setRemainingSeconds(win.remainingSeconds)

      if (!win.allowed && win.reason === 'not_started') {
        setError(win.message ?? 'This session has not started yet.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load session.')
    } finally {
      setLoading(false)
    }
  }, [accessToken, sessionId])

  useEffect(() => {
    void loadWorkspace()
  }, [loadWorkspace])

  // Countdown tick based on authoritative server offset
  useEffect(() => {
    if (!sessionData || sessionData.status === 'ended') {
      setRemainingSeconds(0)
      return
    }

    const endMs = new Date(sessionData.scheduled_end_at).getTime()
    const tick = () => {
      const serverNowMs = Date.now() + serverOffsetMsRef.current
      const secs = Math.max(0, Math.floor((endMs - serverNowMs) / 1000))
      setRemainingSeconds(secs)
      if (secs === 0) {
        setSessionData((prev) => (prev ? { ...prev, status: 'ended' } : prev))
      }
    }

    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [sessionData])

  // Authenticated Socket.IO connection for active/open sessions
  useEffect(() => {
    if (!sessionId || !accessToken || !sessionData || sessionData.status === 'ended' || error) {
      return
    }

    const client = io(API_BASE || undefined, {
      auth: { token: accessToken },
      transports: ['websocket', 'polling'],
    })

    setSocket(client)

    const joinRoom = () => {
      client.emit('session:join', sessionId, (ack?: { ok: boolean; error?: string }) => {
        if (!ack?.ok) {
          setError(ack?.error || 'Unable to join session room.')
        }
      })
    }

    client.on('connect', () => {
      setSocketConnected(true)
      joinRoom()
    })

    client.on('disconnect', () => {
      setSocketConnected(false)
    })

    client.on(
      'session:state',
      (payload: {
        status: SessionStatus
        language: EditorLanguage
        scheduledEndAt: string
        serverTime: string
        participants: Array<{ userId: string }>
      }) => {
        serverOffsetMsRef.current = new Date(payload.serverTime).getTime() - Date.now()
        setLanguage(payload.language)
        setPeerPresent(payload.participants.length > 1)
        setSessionData((prev) =>
          prev
            ? {
                ...prev,
                status: payload.status,
                language: payload.language,
                scheduled_end_at: payload.scheduledEndAt,
              }
            : prev
        )
      }
    )

    client.on('peer:joined', (payload: { participants: Array<{ userId: string }> }) => {
      setPeerPresent(payload.participants.length > 1)
    })

    client.on('peer:left', (payload: { participants: Array<{ userId: string }> }) => {
      setPeerPresent(payload.participants.length > 1)
    })

    client.on('editor:language', (payload: { language: EditorLanguage }) => {
      setLanguage(payload.language)
    })

    client.on('chat:message', (msg: SessionMessage) => {
      setMessages((prev) =>
        prev.some((existing) => existing.id === msg.id) ? prev : [...prev, msg]
      )
    })

    client.on('session:expired', () => {
      setSessionData((prev) => (prev ? { ...prev, status: 'ended' } : prev))
      setRemainingSeconds(0)
      setPeerPresent(false)
    })

    client.on('session:replaced', (payload: { reason?: string }) => {
      setError(payload?.reason || 'Session opened in another window.')
    })

    return () => {
      client.emit('session:leave')
      client.disconnect()
      setSocket(null)
      setSocketConnected(false)
    }
  }, [accessToken, error, sessionData?.id, sessionData?.status, sessionId])

  function handleLanguageChange(nextLang: EditorLanguage) {
    if (!socket || isClosed) return
    socket.emit('editor:language', { language: nextLang })
  }

  async function handleEndSession() {
    if (!sessionId || !accessToken) return
    setEnding(true)
    try {
      const { session } = await sessionsApi.endSession(accessToken, sessionId)
      setSessionData(session)
    } catch {
      // Ignore if already ended
    } finally {
      setEnding(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
          <p className="text-sm text-slate-400">Authorizing session workspace...</p>
        </div>
      </div>
    )
  }

  if (error || !sessionData || !profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
        <Card className="w-full max-w-md space-y-4 p-6">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div>
              <h1 className="text-base font-semibold text-slate-100">
                Session Access Unavailable
              </h1>
              <p className="mt-1 text-xs text-slate-400">
                {error || 'This session does not exist or you are not authorized to view it.'}
              </p>
            </div>
          </div>
          <Link to="/dashboard" className="inline-block">
            <Button variant="secondary" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Dashboard
            </Button>
          </Link>
        </Card>
      </div>
    )
  }

  const isClosed = sessionData.status === 'ended' || remainingSeconds === 0
  const isMentor = profile.role === 'mentor'

  return (
    <div className="flex min-h-screen flex-col">
      {/* Workspace Header */}
      <header className="border-b border-white/10 bg-[#060d1a]/85 px-4 py-3 backdrop-blur-xl sm:px-6">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link to="/dashboard">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-4 w-4" />
                Dashboard
              </Button>
            </Link>
            <div className="h-5 w-px bg-white/15" aria-hidden="true" />
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-base font-semibold text-white sm:text-lg">
                  {sessionData.title}
                </h1>
                <Badge tone={statusTone[sessionData.status]}>
                  {sessionData.status}
                </Badge>
              </div>
              <p className="text-xs text-slate-400">
                Mentor: {sessionData.mentor?.full_name ?? 'Mentor'} • Student:{' '}
                {sessionData.student?.full_name ?? 'Student'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs ${
                isClosed
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  : remainingSeconds <= 300
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-slate-800 bg-slate-900 text-slate-200'
              }`}
              title="Server-synchronized remaining session time"
            >
              <Clock className="h-3.5 w-3.5" />
              {isClosed ? '00:00 (Ended)' : formatCountdown(remainingSeconds)}
            </div>

            <span
              className={`inline-flex items-center gap-1 text-xs ${
                socketConnected ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              {socketConnected ? (
                <>
                  <Wifi className="h-3.5 w-3.5" />
                  Live
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5" />
                  Offline
                </>
              )}
            </span>

            {isMentor && !isClosed && (
              <Button
                variant="danger"
                size="sm"
                loading={ending}
                onClick={() => void handleEndSession()}
              >
                <StopCircle className="h-3.5 w-3.5" />
                End Session
              </Button>
            )}
          </div>
        </div>
      </header>

      {isClosed && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-center text-xs text-rose-200">
          This session has ended. Editing, chat, and video calling are disabled; history remains readable.
        </div>
      )}

      {/* Three-Area Workspace */}
      <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        <div className="flex flex-col lg:col-span-8">
          <CollaborativeEditor
            sessionId={sessionData.id}
            accessToken={accessToken}
            socket={socket}
            language={language}
            disabled={isClosed}
            userName={profile.full_name}
            userRole={profile.role}
            onLanguageChange={handleLanguageChange}
          />
        </div>

        <div className="flex flex-col gap-4 lg:col-span-4">
          <VideoCallPanel
            sessionId={sessionData.id}
            accessToken={accessToken}
            socket={socket}
            userRole={profile.role}
            peerPresent={peerPresent}
            disabled={isClosed}
          />

          <SessionChat
            socket={socket}
            messages={messages}
            currentUserId={profile.id}
            disabled={isClosed}
          />
        </div>
      </main>
    </div>
  )
}
