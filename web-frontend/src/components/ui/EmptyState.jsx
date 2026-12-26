import React from 'react';
import { cn } from '../../utils/cn.js';

/**
 * Empty state that always explains what the user can do next.
 */
export default function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className = '',
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center rounded-card border border-dashed border-line bg-surface px-6 py-10 text-center',
        className
      )}
    >
      {Icon && (
        <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-canvas text-ink-secondary">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      )}
      <h2 className="m-0 text-base font-semibold text-ink">{title}</h2>
      {description && (
        <p className="mt-1.5 mb-0 max-w-md text-sm text-ink-secondary">{description}</p>
      )}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
