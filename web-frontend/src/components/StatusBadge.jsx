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
  },
  Assigned: {
    bg: 'bg-status-Assigned-bg',
    text: 'text-status-Assigned-text',
    dot: 'bg-status-Assigned-dot',
  },
  InProgress: {
    bg: 'bg-status-InProgress-bg',
    text: 'text-status-InProgress-text',
    dot: 'bg-status-InProgress-dot',
  },
  Resolved: {
    bg: 'bg-status-Resolved-bg',
    text: 'text-status-Resolved-text',
    dot: 'bg-status-Resolved-dot',
  },
  Rejected: {
    bg: 'bg-status-Rejected-bg',
    text: 'text-status-Rejected-text',
    dot: 'bg-status-Rejected-dot',
  },
};

/**
 * StatusBadge component - displays a pill badge with a colored dot and text label.
 * Dots are static: status is communicated by both colour and label, without
 * continuous motion.
 * @param {string} status - Report status (Submitted, Assigned, InProgress, Resolved, Rejected)
 * @param {string} className - Additional CSS classes
 */
export default function StatusBadge({ status, className = '' }) {
  const config = statusConfig[status] || statusConfig.Submitted;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 self-start rounded-full px-2.5 py-0.5 text-xs font-medium',
        config.bg,
        config.text,
        className
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', config.dot)} aria-hidden="true" />
      {statusLabel(status)}
    </span>
  );
}
