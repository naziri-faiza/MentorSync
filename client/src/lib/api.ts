import type {
  CodeSnippet,
  CreateSessionPayload,
  EditorLanguage,
  MentorshipSession,
  SessionMessage,
  SessionWindowEvaluation,
  StudentAssignment,
} from '../types'

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || ''

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request<T>(
  path: string,
  accessToken: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      ...(options.headers ?? {}),
    },
  })

  const data = (await res.json().catch(() => ({}))) as {
    error?: string
    message?: string
  } & T

  if (!res.ok) {
    throw new ApiError(
      data.error || data.message || `Request failed with status ${res.status}`,
      res.status
    )
  }

  return data
}

export const studentsApi = {
  list(accessToken: string) {
    return request<{ assignments: StudentAssignment[] }>('/api/students', accessToken)
  },

  assign(accessToken: string, email: string) {
    return request<{ assignment: StudentAssignment }>('/api/students', accessToken, {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
  },

  remove(accessToken: string, studentId: string) {
    return request<{ ok: boolean }>(
      `/api/students/${encodeURIComponent(studentId)}`,
      accessToken,
      { method: 'DELETE' }
    )
  },
}

export const sessionsApi = {
  list(accessToken: string) {
    return request<{ sessions: MentorshipSession[]; serverTime: string }>(
      '/api/sessions',
      accessToken
    )
  },

  getById(accessToken: string, sessionId: string) {
    return request<{
      session: MentorshipSession
      serverTime: string
      window: SessionWindowEvaluation
    }>(`/api/sessions/${encodeURIComponent(sessionId)}`, accessToken)
  },

  create(accessToken: string, payload: CreateSessionPayload) {
    return request<{ session: MentorshipSession }>('/api/sessions', accessToken, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  joinByToken(accessToken: string, inviteToken: string) {
    return request<{ session: MentorshipSession }>('/api/sessions/join', accessToken, {
      method: 'POST',
      body: JSON.stringify({ inviteToken }),
    })
  },

  endSession(accessToken: string, sessionId: string) {
    return request<{ session: MentorshipSession }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/end`,
      accessToken,
      { method: 'PATCH' }
    )
  },

  getMessages(accessToken: string, sessionId: string) {
    return request<{ messages: SessionMessage[] }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/messages`,
      accessToken
    )
  },

  getSnippets(accessToken: string, sessionId: string) {
    return request<{ snippets: CodeSnippet[] }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/snippets`,
      accessToken
    )
  },

  createSnippet(
    accessToken: string,
    sessionId: string,
    payload: { title: string; language: EditorLanguage; content: string }
  ) {
    return request<{ snippet: CodeSnippet }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/snippets`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    )
  },

  getIceServers(accessToken: string, sessionId: string) {
    return request<{ iceServers: RTCIceServer[] }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/ice-servers`,
      accessToken
    )
  },
}
