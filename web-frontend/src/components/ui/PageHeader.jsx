import React from 'react';
import { cn } from '../../utils/cn.js';

/**
 * Page title block: one clear heading, optional supporting line and page-level action.
 */
export default function PageHeader({ title, description, actions, className = '' }) {
  return (
    <header
      className={cn(
        'mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between',
        className
      )}
    >
      <div className="min-w-0">
        <h1 className="m-0 text-2xl font-bold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-1.5 mb-0 text-sm text-ink-secondary">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
