import type { ButtonHTMLAttributes, ReactNode } from 'react'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  children: ReactNode
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-r from-[#2ef2c5] to-[#5ce8d2] text-[#060d1a] font-semibold hover:brightness-105 focus-visible:ring-[#2ef2c5] border border-[#7cf7df]/60 shadow-[0_0_20px_rgba(46,242,197,0.22)]',
  secondary:
    'bg-[#0f1f35]/90 text-slate-100 hover:bg-[#162b47] focus-visible:ring-[#2ef2c5]/60 border border-white/15',
  ghost:
    'bg-transparent text-slate-300 hover:bg-white/10 hover:text-white focus-visible:ring-white/30 border border-transparent',
  danger:
    'bg-rose-500/20 text-rose-200 hover:bg-rose-500/30 focus-visible:ring-rose-400 border border-rose-400/40',
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'px-3.5 py-1.5 text-xs',
  md: 'px-4.5 py-2 text-sm',
  lg: 'px-6 py-2.5 text-sm',
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#060d1a] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    >
      {loading && (
        <span
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  )
}
