import type { ReactNode } from 'react'

type BadgeTone = 'neutral' | 'indigo' | 'emerald' | 'amber' | 'rose'

const toneClasses: Record<BadgeTone, string> = {
  neutral: 'bg-white/5 text-slate-300 border-white/15',
  indigo: 'bg-[#9a8cff]/15 text-[#c7bfff] border-[#9a8cff]/35',
  emerald: 'bg-[#2ef2c5]/15 text-[#8ff7df] border-[#2ef2c5]/35',
  amber: 'bg-[#fde2c8]/15 text-[#fde2c8] border-[#fde2c8]/35',
  rose: 'bg-rose-500/15 text-rose-300 border-rose-400/35',
}

interface BadgeProps {
  tone?: BadgeTone
  children: ReactNode
  className?: string
}

export function Badge({ tone = 'neutral', children, className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${toneClasses[tone]} ${className}`}
    >
      {children}
    </span>
  )
}
