import { Code2, LogOut } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'

export function Navbar() {
  const { profile, user, signOut } = useAuth()

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[#060d1a]/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link
          to="/dashboard"
          className="flex items-center gap-3 text-slate-100 transition-opacity hover:opacity-90"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#2ef2c5]/25 to-[#9a8cff]/25 text-[#2ef2c5] ring-1 ring-[#2ef2c5]/40">
            <Code2 className="h-4 w-4" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-display text-lg font-semibold tracking-tight text-white">
              MentorSync
            </span>
            <span className="hidden rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#b8f3e6] sm:inline-block">
              1-on-1
            </span>
          </div>
        </Link>

        {user && (
          <div className="flex items-center gap-3">
            {profile && (
              <div className="hidden items-center gap-2.5 sm:flex">
                <span className="text-sm text-slate-300">{profile.full_name}</span>
                <Badge tone={profile.role === 'mentor' ? 'indigo' : 'emerald'}>
                  {profile.role}
                </Badge>
              </div>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void signOut()}
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        )}
      </div>
    </header>
  )
}
