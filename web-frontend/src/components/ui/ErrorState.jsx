import React from 'react';
import { ExclamationTriangleIcon, ArrowPathIcon } from '@heroicons/react/24/outline';
import { cn } from '../../utils/cn.js';

/**
 * Error state with a consistent Retry action.
 */
export default function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  retryLabel = 'Retry',
  className = '',
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col gap-3 rounded-card border border-status-Rejected-dot/40 bg-status-Rejected-bg px-5 py-4 text-status-Rejected-text sm:flex-row sm:items-center sm:justify-between',
        className
      )}
    >
      <div className="flex items-start gap-3">
        <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div>
          <p className="m-0 text-sm font-semibold">{title}</p>
          {message && <p className="m-0 mt-1 text-sm">{message}</p>}
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-2 rounded-control border border-status-Rejected-dot/50 bg-surface px-3 py-1.5 text-sm font-semibold text-status-Rejected-text transition-colors duration-150 hover:bg-status-Rejected-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
        >
          <ArrowPathIcon className="h-4 w-4" aria-hidden="true" />
          {retryLabel}
        </button>
      )}
    </div>
  );
}
