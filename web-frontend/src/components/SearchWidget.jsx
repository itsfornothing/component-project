import React from 'react';

/**
 * ⌘K pill widget in the top-right of the nav bar.
 * Platform-aware shortcut label (⌘K on Mac / Ctrl K on Windows).
 */
export default function SearchWidget({ onClick }) {
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPod|iPad/.test(navigator.platform);
  const shortcutLabel = isMac ? '⌘K' : 'Ctrl K';

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2 px-3 py-1.5 border border-gray-200 rounded-full text-sm text-ink-secondary hover:border-gray-300 hover:bg-gray-50 transition-colors duration-150"
      aria-label="Open quick actions"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
        />
      </svg>
      <span>Search</span>
      <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-xs font-mono bg-gray-100 border border-gray-300 rounded">
        {shortcutLabel}
      </kbd>
    </button>
  );
}
