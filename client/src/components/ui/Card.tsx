import type { ReactNode } from 'react'

interface CardProps {
  children: ReactNode
  className?: string
}

export function Card({ children, className = '' }: CardProps) {
  return (
    <div
      className={`rounded-2xl border border-white/10 bg-[#0b172a]/80 backdrop-blur-xl shadow-[0_18px_45px_rgba(2,8,20,0.45)] ${className}`}
    >
      {children}
    </div>
  )
}
