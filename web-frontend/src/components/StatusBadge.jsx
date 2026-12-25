import React from 'react';
import { cn } from '../utils/cn.js';
import { statusLabel } from '../utils/statusLabel.js';

/**
 * Status configuration for each report status.
 * Maps to the `status` design tokens in tailwind.config.js. The full utility
 * class names are written out literally so Tailwind includes them in the build.
 */
const statusConfig = {
  Submitted: {
    bg: 'bg-status-Submitted-bg',
    text: 'text-status-Submitted-text',
    dot: 'bg-status-Submitted-dot',
    pulse: true,
  },
  Assigned: {
    bg: 'bg-status-Assigned-bg',
    text: 'text-status-Assigned-text',
    dot: 'bg-status-Assigned-dot',
    pulse: true,
  },
  InProgress: {
    bg: 'bg-status-InProgress-bg',
    text: 'text-status-InProgress-text',
    dot: 'bg-status-InProgress-dot',
    pulse: false,
  },
  Resolved: {
    bg: 'bg-status-Resolved-bg',
    text: 'text-status-Resolved-text',
    dot: 'bg-status-Resolved-dot',
    pulse: false,
  },
  Rejected: {
    bg: 'bg-status-Rejected-bg',
    text: 'text-status-Rejected-text',
    dot: 'bg-status-Rejected-dot',
    pulse: false,
  },
};

/**
 * StatusBadge component - displays a pill badge with colored dot
 * @param {string} status - Report status (Submitted, Assigned, InProgress, Resolved, Rejected)
 * @param {string} className - Additional CSS classes
 */
export default function StatusBadge({ status, className = '' }) {
  const config = statusConfig[status] || statusConfig.Submitted;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium',
        config.bg,
        config.text,
        className
      )}
    >
      <span
        className={cn('w-1.5 h-1.5 rounded-full', config.dot, config.pulse && 'animate-pulse')}
        aria-hidden="true"
      />
      {statusLabel(status)}
    </span>
  );
}
