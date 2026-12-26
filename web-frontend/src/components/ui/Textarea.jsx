import React, { forwardRef, useId } from 'react';
import { cn } from '../../utils/cn.js';
import { FieldError } from './Input.jsx';

export const Textarea = forwardRef(function Textarea(
  { id, label, error, hint, className = '', containerClassName = '', required, rows = 4, ...props },
  ref
) {
  const autoId = useId();
  const textareaId = id || autoId;
  const errorId = `${textareaId}-error`;
  const hintId = `${textareaId}-hint`;

  return (
    <div className={cn('flex w-full flex-col gap-1.5', containerClassName)}>
      {label && (
        <label htmlFor={textareaId} className="text-sm font-medium text-ink">
          {label}
          {required && (
            <span
              className="ml-0.5 text-status-Rejected-text after:content-['*']"
              aria-hidden="true"
            />
          )}
        </label>
      )}
      <textarea
        ref={ref}
        id={textareaId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : hint ? hintId : undefined}
        className={cn(
          'w-full resize-y rounded-control border bg-surface px-3 py-2 text-base text-ink placeholder:text-ink-secondary transition-colors duration-150 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:bg-canvas disabled:text-ink-secondary sm:text-sm',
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

export default Textarea;
