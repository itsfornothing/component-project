import React from 'react';
import { cn } from '../../utils/cn.js';

/**
 * Static loading placeholder (no continuous animation).
 */
export default function Skeleton({ className = '' }) {
  return <div aria-hidden="true" className={cn('rounded-control bg-canvas', className)} />;
}

export function SkeletonList({ rows = 3, label = 'Loading…' }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="rounded-card border border-line bg-surface p-4">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="mt-3 h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}
