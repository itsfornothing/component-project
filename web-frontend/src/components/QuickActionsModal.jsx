import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MagnifyingGlassIcon,
  DocumentTextIcon,
  PlusIcon,
  MapIcon,
  BellIcon,
  ClipboardDocumentListIcon,
  InboxIcon,
} from '@heroicons/react/24/outline';
import { cn } from '../utils/cn.js';
import StatusBadge from './StatusBadge.jsx';

const isMacPlatform = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);

/**
 * Quick actions modal (⌘K / Ctrl K).
 * Frosted glass surface, 150 ms slide-down, autofocused search input,
 * arrow-key navigation, Enter to run, Escape to close, focus trapped in the
 * dialog and returned to the trigger on close.
 */
export default function QuickActionsModal({
  isOpen,
  onClose,
  recentReports = [],
  role = 'citizen',
  returnFocusRef = null,
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);
  const dialogRef = useRef(null);

  // Debounce the query
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // When the modal opens, focus the input and remember where focus came from.
  // When it closes, return focus to the trigger.
  useEffect(() => {
    if (!isOpen) return undefined;

    const previousFocus = document.activeElement;
    if (inputRef.current) {
      inputRef.current.focus();
    }
    setQuery('');
    setDebouncedQuery('');
    setSelectedIndex(0);

    return () => {
      const target = returnFocusRef?.current || previousFocus;
      if (target && typeof target.focus === 'function') {
        target.focus();
      }
    };
  }, [isOpen, returnFocusRef]);

  const isMac = isMacPlatform();
  const modLabel = isMac ? '⌘' : 'Ctrl+';
  const shiftLabel = isMac ? '⇧' : 'Shift+';

  // Global role-appropriate shortcuts while the modal is open.
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleGlobalKeyDown = (e) => {
      const mac = isMacPlatform();
      const modKey = mac ? e.metaKey : e.ctrlKey;
      if (!modKey) return;
      const key = e.key.toLowerCase();

      if (key === 'n' && e.shiftKey) {
        e.preventDefault();
        navigate('/notifications');
        onClose();
      } else if (!e.shiftKey && key === 'n' && role === 'citizen') {
        e.preventDefault();
        navigate('/reports/new');
        onClose();
      } else if (!e.shiftKey && key === 'm') {
        e.preventDefault();
        navigate('/map');
        onClose();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isOpen, navigate, onClose, role]);

  if (!isOpen) return null;

  const quickActions = [
    ...(role === 'citizen'
      ? [
          {
            label: 'New report',
            shortcut: `${modLabel}N`,
            Icon: PlusIcon,
            action: () => {
              navigate('/reports/new');
              onClose();
            },
          },
        ]
      : []),
    ...(role === 'officer'
      ? [
          {
            label: 'My queue',
            shortcut: '',
            Icon: ClipboardDocumentListIcon,
            action: () => {
              navigate('/queue');
              onClose();
            },
          },
        ]
      : []),
    ...(role === 'admin'
      ? [
          {
            label: 'All reports',
            shortcut: '',
            Icon: InboxIcon,
            action: () => {
              navigate('/admin/reports');
              onClose();
            },
          },
        ]
      : []),
    {
      label: 'Open map',
      shortcut: `${modLabel}M`,
      Icon: MapIcon,
      action: () => {
        navigate('/map');
        onClose();
      },
    },
    {
      label: 'Notifications',
      shortcut: `${modLabel}${shiftLabel}N`,
      Icon: BellIcon,
      action: () => {
        navigate('/notifications');
        onClose();
      },
    },
  ];

  const normalizedQuery = debouncedQuery.toLowerCase();

  const filteredRecent = recentReports
    .filter(
      (report) =>
        report.title?.toLowerCase().includes(normalizedQuery) ||
        report.id?.toLowerCase().includes(normalizedQuery)
    )
    .slice(0, 5);

  const filteredActions = quickActions.filter((action) =>
    action.label.toLowerCase().includes(normalizedQuery)
  );

  const allItems = [
    ...filteredRecent.map((r) => ({ type: 'report', data: r })),
    ...filteredActions.map((a) => ({ type: 'action', data: a })),
  ];

  const activeIndex = allItems.length === 0 ? -1 : Math.min(selectedIndex, allItems.length - 1);

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }

    if (e.key === 'Tab') {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = Array.from(
        dialog.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !dialog.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }

    if (allItems.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (activeIndex + 1 + allItems.length) % allItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (activeIndex - 1 + allItems.length) % allItems.length);
    } else if (e.key === 'Enter') {
      const item = allItems[activeIndex];
      if (!item) return;
      e.preventDefault();
      if (item.type === 'report') {
        navigate(`/reports/${item.data.id}`);
        onClose();
      } else if (item.type === 'action') {
        item.data.action();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-ink/30 px-4 pt-20 sm:pt-24"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Quick actions"
        className="glass animate-slideDown w-full max-w-xl rounded-modal border border-line shadow-panel transition-all duration-150 ease-out"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="border-b border-line p-3">
          <div className="flex items-center gap-2 rounded-control bg-surface px-3">
            <MagnifyingGlassIcon className="h-5 w-5 shrink-0 text-ink-secondary" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search reports, actions…"
              aria-label="Search reports and actions"
              className="h-10 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-secondary sm:text-sm"
            />
          </div>
        </div>

        <div className="max-h-[min(30rem,calc(100vh-11rem))] overflow-y-auto p-2">
          {filteredRecent.length > 0 && (
            <div className="pb-1">
              <div className="px-3 py-2 text-xs font-semibold text-ink-secondary">Recent</div>
              {filteredRecent.map((report, idx) => (
                <button
                  key={report.id}
                  type="button"
                  onClick={() => {
                    navigate(`/reports/${report.id}`);
                    onClose();
                  }}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-control px-3 py-2 text-left transition-colors duration-150',
                    activeIndex === idx
                      ? 'bg-brand-light text-brand'
                      : 'text-ink hover:bg-canvas'
                  )}
                >
                  <DocumentTextIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{report.title}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-secondary">
                      <span>#{report.id?.slice(0, 8)}</span>
                      <span aria-hidden="true">·</span>
                      <StatusBadge status={report.status} />
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {filteredActions.length > 0 && (
            <div className="pb-1">
              <div className="px-3 py-2 text-xs font-semibold text-ink-secondary">
                Quick actions
              </div>
              {filteredActions.map((action, idx) => {
                const globalIdx = filteredRecent.length + idx;
                const Icon = action.Icon;
                return (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.action}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-control px-3 py-2 text-left transition-colors duration-150',
                      activeIndex === globalIdx
                        ? 'bg-brand-light text-brand'
                        : 'text-ink hover:bg-canvas'
                    )}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <span className="text-sm font-medium">{action.label}</span>
                    </span>
                    {action.shortcut && (
                      <kbd className="rounded-control border border-line bg-surface px-1.5 py-0.5 font-sans text-xs font-medium text-ink-secondary">
                        {action.shortcut}
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {allItems.length === 0 && (
            <div className="px-6 py-10 text-center text-sm text-ink-secondary">
              No results found. Try a report title or action name.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
