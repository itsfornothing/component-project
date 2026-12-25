import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { cn } from '../utils/cn.js';
import StatusBadge from './StatusBadge.jsx';

/**
 * Quick Actions modal (⌘K).
 * Opens on ⌘K / Ctrl K keydown or on widget click.
 * .glass surface, max-w-xl, slide-down + fade-in 150ms animation.
 * Autofocused text input; two sections: RECENT and QUICK ACTIONS.
 * Real-time client-side filtering (300ms debounce).
 * Keyboard navigation: arrow keys, Enter, Escape.
 */
export default function QuickActionsModal({ isOpen, onClose, recentReports = [] }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);

  // Debounce the query
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // Auto-focus input when modal opens
  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
      setQuery('');
      setDebouncedQuery('');
      setSelectedIndex(0);
    }
  }, [isOpen]);

  // Global ⌘N / ⌘M shortcuts while the modal is open.
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleGlobalKeyDown = (e) => {
      const isMac = /Mac|iPhone|iPod|iPad/.test(navigator.platform);
      const modKey = isMac ? e.metaKey : e.ctrlKey;
      if (!modKey) return;
      const key = e.key.toLowerCase();
      if (key === 'n') {
        e.preventDefault();
        navigate('/reports/new');
        onClose();
      } else if (key === 'm') {
        e.preventDefault();
        navigate('/map');
        onClose();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isOpen, navigate, onClose]);

  if (!isOpen) return null;

  // Quick actions
  const quickActions = [
    {
      label: 'New Report',
      shortcut: '⌘N',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
        </svg>
      ),
      action: () => {
        navigate('/reports/new');
        onClose();
      },
    },
    {
      label: 'Open Map',
      shortcut: '⌘M',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7"
          />
        </svg>
      ),
      action: () => {
        navigate('/map');
        onClose();
      },
    },
    {
      label: 'Notifications',
      shortcut: '⌘⇧N',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
          />
        </svg>
      ),
      action: () => {
        navigate('/notifications');
        onClose();
      },
    },
  ];

  const normalizedQuery = debouncedQuery.toLowerCase();

  // Filter recent reports (client-side, debounced)
  const filteredRecent = recentReports
    .filter(
      (report) =>
        report.title?.toLowerCase().includes(normalizedQuery) ||
        report.id?.toLowerCase().includes(normalizedQuery)
    )
    .slice(0, 5);

  // Filter quick actions
  const filteredActions = quickActions.filter((action) =>
    action.label.toLowerCase().includes(normalizedQuery)
  );

  // All items (for keyboard navigation)
  const allItems = [
    ...filteredRecent.map((r) => ({ type: 'report', data: r })),
    ...filteredActions.map((a) => ({ type: 'action', data: a })),
  ];

  // Handle keyboard navigation
  const handleKeyDown = (e) => {
    if (allItems.length === 0) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % allItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + allItems.length) % allItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (allItems[selectedIndex]) {
        const item = allItems[selectedIndex];
        if (item.type === 'report') {
          navigate(`/reports/${item.data.id}`);
          onClose();
        } else if (item.type === 'action') {
          item.data.action();
        }
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/30 z-50 flex items-start justify-center pt-24 px-4"
      onClick={onClose}
    >
      <div
        className="glass rounded-2xl shadow-panel max-w-xl w-full animate-slideDown transition-all duration-150 ease-out"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search input */}
        <div className="p-4 border-b border-gray-200/50">
          <div className="flex items-center gap-2">
            <svg
              className="w-5 h-5 text-ink-muted"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search reports, actions…"
              className="flex-1 outline-none bg-transparent text-ink-primary placeholder-ink-muted"
            />
          </div>
        </div>

        {/* Results */}
        <div className="max-h-96 overflow-y-auto">
          {/* RECENT section */}
          {filteredRecent.length > 0 && (
            <div className="p-2">
              <div className="px-3 py-2 text-xs font-semibold text-ink-muted uppercase tracking-wider">
                Recent
              </div>
              {filteredRecent.map((report, idx) => {
                const globalIdx = idx;
                return (
                  <button
                    key={report.id}
                    type="button"
                    onClick={() => {
                      navigate(`/reports/${report.id}`);
                      onClose();
                    }}
                    className={cn(
                      'w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left transition-colors duration-100',
                      selectedIndex === globalIdx
                        ? 'bg-brand-light text-brand'
                        : 'text-ink-primary hover:bg-gray-100'
                    )}
                  >
                    <svg
                      className="w-5 h-5 flex-shrink-0"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                      />
                    </svg>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">{report.title}</div>
                      <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                        <span>#{report.id?.slice(0, 8)}</span>
                        <span aria-hidden="true">·</span>
                        <StatusBadge status={report.status} />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* QUICK ACTIONS section */}
          {filteredActions.length > 0 && (
            <div className="p-2">
              <div className="px-3 py-2 text-xs font-semibold text-ink-muted uppercase tracking-wider">
                Quick Actions
              </div>
              {filteredActions.map((action, idx) => {
                const globalIdx = filteredRecent.length + idx;
                return (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.action}
                    className={cn(
                      'w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left transition-colors duration-100',
                      selectedIndex === globalIdx
                        ? 'bg-brand-light text-brand'
                        : 'text-ink-primary hover:bg-gray-100'
                    )}
                  >
                    <div className="flex items-center gap-3">
                      {action.icon}
                      <span className="font-medium">{action.label}</span>
                    </div>
                    <kbd className="px-1.5 py-0.5 text-xs font-mono bg-gray-100 border border-gray-300 rounded">
                      {action.shortcut}
                    </kbd>
                  </button>
                );
              })}
            </div>
          )}

          {/* No results */}
          {allItems.length === 0 && (
            <div className="p-8 text-center text-ink-muted">No results found</div>
          )}
        </div>
      </div>
    </div>
  );
}
