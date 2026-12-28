import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { cn } from '../../utils/cn.js';

const baseClasses =
  'inline-flex items-center justify-center gap-2 rounded-control font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

const variantClasses = {
  primary: 'bg-brand text-white hover:bg-brand-hover',
  secondary: 'border border-line bg-surface text-ink hover:bg-canvas',
  ghost: 'text-ink-secondary hover:bg-canvas hover:text-ink',
  danger:
    'border border-status-Rejected-bg bg-surface text-status-Rejected-text hover:bg-status-Rejected-bg',
};

const sizeClasses = {
  sm: 'min-h-[36px] px-3 py-1.5 text-sm',
  md: 'min-h-[40px] px-4 py-2 text-sm',
};

function buttonClasses(variant, size, className) {
  return cn(baseClasses, variantClasses[variant], sizeClasses[size], className);
}

/**
 * Shared button with consistent variants, focus ring, disabled and loading states.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className = '',
  children,
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses(variant, size, className)}
      {...props}
    >
      {loading && <ArrowPathIcon className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

/**
 * Link styled as a button for navigation actions.
 */
export function ButtonLink({ variant = 'primary', size = 'md', className = '', ...props }) {
  return <Link className={buttonClasses(variant, size, className)} {...props} />;
}

export default Button;
