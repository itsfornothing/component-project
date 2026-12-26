import React, { forwardRef } from 'react';
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';

/**
 * Compact ⌘K top-bar trigger.
 * Platform-aware shortcut label (⌘K on Mac / Ctrl K on Windows/Linux).
 */
const SearchWidget = forwardRef(function SearchWidget({ onClick }, ref) {
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPod|iPad/.test(navigator.platform);
  const shortcutLabel = isMac ? '⌘K' : 'Ctrl K';

  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className="inline-flex h-10 items-center gap-2 rounded-control border border-line bg-surface px-2.5 text-sm text-ink-secondary transition-colors duration-150 hover:border-brand/40 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
      aria-label="Open quick actions"
      aria-haspopup="dialog"
    >
      <MagnifyingGlassIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="hidden sm:inline">Search</span>
      <kbd className="hidden items-center rounded-control border border-line bg-canvas px-1.5 py-0.5 font-sans text-xs font-medium text-ink-secondary md:inline-flex">
        {shortcutLabel}
      </kbd>
    </button>
  );
});

export default SearchWidget;
