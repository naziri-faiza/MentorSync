import { useCallback, useEffect, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { sessionsApi } from '../lib/api'
import type { MentorshipSession } from '../types'
import { Navbar } from '../components/layout/Navbar'
import { MentorDashboard } from '../components/dashboard/MentorDashboard'
import { StudentDashboard } from '../components/dashboard/StudentDashboard'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'

export function DashboardPage() {
  const { profile, session, refreshProfile } = useAuth()
  const [sessions, setSessions] = useState<MentorshipSession[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const accessToken = session?.access_token ?? ''

  const loadSessions = useCallback(async () => {
    if (!accessToken) return
    setLoading(true)
    setError(null)
    try {
      const data = await sessionsApi.list(accessToken)
      setSessions(data.sessions)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load sessions.')
    } finally {
      setLoading(false)
    }
  }, [accessToken])

  useEffect(() => {
    if (profile && accessToken) {
      void loadSessions()
    }
  }, [profile, accessToken, loadSessions])

  return (
    <div className="min-h-screen">
      <Navbar />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {!profile ? (
          <Card className="mx-auto max-w-lg p-6">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="space-y-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">
                    Profile not found
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Your account is authenticated, but your <code className="font-mono">profiles</code> row was not found. Make sure you have run <code className="font-mono">supabase/schema.sql</code> in your Supabase SQL Editor.
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void refreshProfile()}>
                  Retry loading profile
                </Button>
              </div>
            </div>
          </Card>
        ) : profile.role === 'mentor' ? (
          <MentorDashboard
            profile={profile}
            accessToken={accessToken}
            sessions={sessions}
            loading={loading}
            error={error}
            onSessionsChanged={loadSessions}
          />
        ) : (
          <StudentDashboard
            profile={profile}
            accessToken={accessToken}
            sessions={sessions}
            loading={loading}
            error={error}
            onSessionsChanged={loadSessions}
          />
        )}
      </main>
    </div>
  )
}
