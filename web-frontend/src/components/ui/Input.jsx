import React, { forwardRef, useId } from 'react';
import { ExclamationCircleIcon } from '@heroicons/react/24/outline';
import { cn } from '../../utils/cn.js';

const controlBase =
  'w-full rounded-control border bg-surface px-3 text-base text-ink placeholder:text-ink-secondary transition-colors duration-150 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:bg-canvas disabled:text-ink-secondary sm:text-sm';

export function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="m-0 flex items-center gap-1.5 text-xs text-status-Rejected-text"
    >
      <ExclamationCircleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

export const Input = forwardRef(function Input(
  { id, label, error, hint, className = '', containerClassName = '', required, ...props },
  ref
) {
  const autoId = useId();
  const inputId = id || autoId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;

  return (
    <div className={cn('flex w-full flex-col gap-1.5', containerClassName)}>
      {label && (
        <label htmlFor={inputId} className="text-sm font-medium text-ink">
          {label}
          {required && (
            <span
              className="ml-0.5 text-status-Rejected-text after:content-['*']"
              aria-hidden="true"
            />
          )}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : hint ? hintId : undefined}
        className={cn(
          controlBase,
          'h-10',
          error ? 'border-status-Rejected-dot' : 'border-line',
          className
        )}
        required={required}
        {...props}
      />
      {hint && !error && (
        <p id={hintId} className="m-0 text-xs text-ink-secondary">
          {hint}
        </p>
      )}
      <FieldError id={errorId} message={error} />
    </div>
  );
});

export default Input;
