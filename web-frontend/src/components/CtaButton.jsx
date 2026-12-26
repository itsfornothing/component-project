import React, { useState } from 'react';
import { PaperAirplaneIcon } from '@heroicons/react/24/outline';
import { cn } from '../utils/cn.js';

/**
 * Primary CTA button with a fixed-width label swap and looping paper-plane icon.
 * The accessible name always stays the rest label; the visual label swaps on
 * hover for pointer users.
 */
export default function CtaButton({
  label,
  hoverLabel,
  icon: Icon = PaperAirplaneIcon,
  onClick,
  disabled = false,
  loading = false,
  className = '',
  type = 'submit',
  ...props
}) {
  const [isHovered, setIsHovered] = useState(false);

  const showHover = isHovered && !disabled && !loading && Boolean(hoverLabel);
  const displayLabel = loading ? 'Loading...' : showHover ? hoverLabel : label;
  const reserveHover = hoverLabel || label;

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      aria-label={label}
      aria-busy={loading || undefined}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={cn(
        'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-brand px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
        className
      )}
      {...props}
    >
      <span className="cta-label" data-rest={label} data-hover={reserveHover}>
        <span className="cta-label__text">{displayLabel}</span>
      </span>
      <Icon
        className={cn('h-4 w-4 shrink-0', showHover && 'cta-icon-fly')}
        aria-hidden="true"
      />
    </button>
  );
}
