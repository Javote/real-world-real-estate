import { Loader2 } from 'lucide-react'
import { cn } from '#/lib/cn'

interface ButtonProps {
  children: React.ReactNode
  type?: 'button' | 'submit'
  disabled?: boolean
  loading?: boolean
  onClick?: () => void
  className?: string
  testId?: string
}

const BASE =
  'flex items-center justify-center gap-s2 rounded-md px-s4 py-s3 font-medium transition-colors disabled:opacity-60'

function Boton({
  children,
  type = 'button',
  disabled,
  loading,
  onClick,
  className,
  testId,
  tono
}: ButtonProps & { tono: string }) {
  return (
    <button
      type={type}
      data-testid={testId}
      onClick={onClick}
      disabled={disabled || loading}
      className={cn(BASE, tono, className)}
    >
      {loading ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  )
}

export function PrimaryButton(props: ButtonProps) {
  return <Boton {...props} tono="bg-primary text-white active:bg-primary-dark" />
}

export function SecondaryButton(props: ButtonProps) {
  return (
    <Boton {...props} tono="border border-border bg-card text-text-primary active:bg-surface-alt" />
  )
}

export function DangerButton({
  variant = 'danger',
  ...props
}: ButtonProps & { variant?: 'danger' | 'corrective' }) {
  return (
    <Boton
      {...props}
      tono={variant === 'danger' ? 'bg-danger text-white' : 'bg-pending text-white'}
    />
  )
}
