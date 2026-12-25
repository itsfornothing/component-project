import React, { useState } from 'react';
import { PaperAirplaneIcon } from '@heroicons/react/24/outline';

/**
 * Primary CTA button with hover state label swap and icon animation
 * @param {string} label - Rest state text
 * @param {string} hoverLabel - Hover state text
 * @param {React.Component} icon - Icon component (defaults to PaperAirplaneIcon)
 * @param {function} onClick - Click handler
 * @param {boolean} disabled - Disabled state
 * @param {boolean} loading - Loading state
 */
export default function CtaButton({
  label,
  hoverLabel,
  icon: Icon = PaperAirplaneIcon,
  onClick,
  disabled = false,
  loading = false,
  className = '',
  ...props
}) {
  const [isHovered, setIsHovered] = useState(false);

  const displayLabel = isHovered && hoverLabel ? hoverLabel : label;

  return (
    <button
      type="submit"
      onClick={onClick}
      disabled={disabled || loading}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`
        inline-flex items-center justify-center gap-2 
        px-6 py-3 rounded-lg
        bg-brand hover:bg-brand-hover
        text-white font-medium
        transition-colors duration-150
        disabled:opacity-50 disabled:cursor-not-allowed
        ${className}
      `}
      {...props}
    >
      <span>{loading ? 'Loading...' : displayLabel}</span>
      <Icon className={`w-5 h-5 ${isHovered && !loading && !disabled ? 'cta-icon-fly' : ''}`} />
    </button>
  );
}
