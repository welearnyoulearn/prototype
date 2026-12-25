import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The top of a screen: where am I, what is this for, and the main action. */
export function PageHeader({ title, description, eyebrow, actions, className, testId }: {
  title: ReactNode
  description?: ReactNode
  eyebrow?: ReactNode
  actions?: ReactNode
  className?: string
  testId?: string
}) {
  return (
    <header className={cn('wl-page-header', className)} data-testid={testId}>
      <div className="min-w-0">
        {eyebrow && <p className="wl-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="wl-page-desc">{description}</p>}
      </div>
      {actions && <div className="wl-page-actions">{actions}</div>}
    </header>
  )
}

/** A titled surface. Use for each block of a dashboard or a form. */
export function Panel({ title, description, icon, action, children, className, bodyClassName, id, testId }: {
  title?: ReactNode
  description?: ReactNode
  icon?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  id?: string
  testId?: string
}) {
  return (
    <section className={cn('wl-panel', className)} aria-labelledby={title && id ? id : undefined} data-testid={testId}>
      {(title || action) && (
        <div className="wl-panel-head">
          {icon && <span className="wl-panel-icon" aria-hidden="true">{icon}</span>}
          <div className="min-w-0 flex-1">
            <h2 id={id}>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          {action}
        </div>
      )}
      <div className={cn('wl-panel-body', bodyClassName)}>{children}</div>
    </section>
  )
}
