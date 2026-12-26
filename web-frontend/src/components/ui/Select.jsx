import React, { forwardRef, useId } from 'react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { cn } from '../../utils/cn.js';
import { FieldError } from './Input.jsx';

export const Select = forwardRef(function Select(
  { id, label, error, hint, className = '', containerClassName = '', children, required, ...props },
  ref
) {
  const autoId = useId();
  const selectId = id || autoId;
  const errorId = `${selectId}-error`;
  const hintId = `${selectId}-hint`;

  return (
    <div className={cn('flex w-full flex-col gap-1.5', containerClassName)}>
      {label && (
        <label htmlFor={selectId} className="text-sm font-medium text-ink">
          {label}
          {required && (
            <span
              className="ml-0.5 text-status-Rejected-text after:content-['*']"
              aria-hidden="true"
            />
          )}
        </label>
      )}
      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={cn(
            'h-10 w-full appearance-none rounded-control border bg-surface pl-3 pr-9 text-base text-ink transition-colors duration-150 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:bg-canvas disabled:text-ink-secondary sm:text-sm',
            error ? 'border-status-Rejected-dot' : 'border-line',
            className
          )}
          required={required}
          {...props}
        >
          {children}
        </select>
        <ChevronDownIcon
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-secondary"
          aria-hidden="true"
        />
      </div>
      {hint && !error && (
        <p id={hintId} className="m-0 text-xs text-ink-secondary">
          {hint}
        </p>
      )}
      <FieldError id={errorId} message={error} />
    </div>
  );
});

export default Select;
