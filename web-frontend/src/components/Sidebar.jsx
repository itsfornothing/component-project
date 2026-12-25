import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDoubleLeftIcon, ChevronDoubleRightIcon } from '@heroicons/react/24/outline';
import { cn } from '../utils/cn.js';

/**
 * Grouped, icon-labelled, collapsible sidebar.
 * 240px on lg:, 64px icon-rail on md: (and when collapsed on lg:), bottom
 * sheet on < md:. Groups a user's role never sees are not rendered.
 */
export default function Sidebar({ role, collapsed, onToggleCollapse }) {
  const location = useLocation();
  const [internalCollapsed, setInternalCollapsed] = useState(false);

  // Allow the parent (AppLayout) to control the collapsed state; fall back to
  // local state when Sidebar is rendered on its own.
  const isCollapsed = collapsed ?? internalCollapsed;
  const toggleCollapse = () => {
    if (onToggleCollapse) {
      onToggleCollapse();
    } else {
      setInternalCollapsed((value) => !value);
    }
  };

  // Group structure
  const groups = [
    {
      label: 'REPORTS',
      items: [
        {
          path: '/dashboard',
          label: 'My Reports',
          icon: (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
          ),
          roles: ['citizen'],
        },
        {
          path: '/reports/new',
          label: 'New Report',
          icon: (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 4v16m8-8H4"
              />
            </svg>
          ),
          roles: ['citizen'],
        },
        {
          path: '/map',
          label: 'Map View',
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
          roles: ['citizen', 'officer', 'admin'],
        },
      ],
    },
    {
      label: 'WORK',
      items: [
        {
          path: '/queue',
          label: 'My Queue',
          icon: (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
              />
            </svg>
          ),
          roles: ['officer'],
        },
      ],
    },
    {
      label: 'ADMIN',
      items: [
        {
          path: '/admin/users',
          label: 'Users',
          icon: (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
              />
            </svg>
          ),
          roles: ['admin'],
        },
        {
          path: '/admin/departments',
          label: 'Departments',
          icon: (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
              />
            </svg>
          ),
          roles: ['admin'],
        },
        {
          path: '/analytics',
          label: 'Analytics',
          icon: (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
              />
            </svg>
          ),
          roles: ['admin', 'officer'],
        },
      ],
    },
    {
      label: 'SYSTEM',
      items: [
        {
          path: '/notifications',
          label: 'Notifications',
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
          roles: ['citizen', 'officer', 'admin'],
        },
      ],
    },
  ];

  // Filter groups based on role; groups with no visible items are dropped.
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.roles.includes(role)),
    }))
    .filter((group) => group.items.length > 0);

  const allItems = visibleGroups.flatMap((group) => group.items);

  return (
    <>
      {/* Desktop & Tablet: fixed sidebar (64px rail on md:, 240px or 64px on lg:) */}
      <aside
        className={cn(
          'hidden md:flex md:flex-col md:fixed md:inset-y-0 md:bg-white md:border-r md:border-gray-200 md:z-30 md:transition-all md:duration-200',
          isCollapsed ? 'md:w-16' : 'md:w-16 lg:w-60'
        )}
        data-collapsed={isCollapsed ? 'true' : 'false'}
      >
        <div className="flex flex-col flex-1 overflow-y-auto py-4 px-2 lg:px-3 space-y-6">
          {visibleGroups.map((group) => (
            <div key={group.label}>
              <div
                className={cn(
                  'px-3 mb-2 text-[11px] font-semibold text-ink-muted uppercase tracking-wider',
                  isCollapsed ? 'hidden' : 'hidden lg:block'
                )}
              >
                {group.label}
              </div>
              <nav className="space-y-1" aria-label={`${group.label} navigation`}>
                {group.items.map((item) => {
                  const isActive = location.pathname === item.path;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2 rounded-lg transition-colors duration-150',
                        isCollapsed ? 'justify-center' : 'justify-center lg:justify-start',
                        isActive
                          ? 'bg-brand-light text-brand font-medium'
                          : 'text-ink-secondary hover:bg-gray-50'
                      )}
                      title={item.label}
                    >
                      {item.icon}
                      <span className={isCollapsed ? 'hidden' : 'hidden lg:inline'}>
                        {item.label}
                      </span>
                    </Link>
                  );
                })}
              </nav>
            </div>
          ))}

          <div className="mt-auto pt-4 border-t border-gray-200/70">
            <button
              type="button"
              onClick={toggleCollapse}
              aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:flex w-full items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm text-ink-secondary hover:bg-gray-50 transition-colors duration-150"
            >
              {isCollapsed ? (
                <ChevronDoubleRightIcon className="w-5 h-5" aria-hidden="true" />
              ) : (
                <ChevronDoubleLeftIcon className="w-5 h-5" aria-hidden="true" />
              )}
              {!isCollapsed && <span>Collapse</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile: icons-only bottom sheet anchored to the bottom edge */}
      <nav
        aria-label="Mobile navigation"
        className="bottom-sheet md:hidden fixed bottom-0 inset-x-0 bg-white/90 backdrop-blur-glass border-t border-gray-200/70 rounded-t-2xl shadow-panel z-30 px-2 pt-1.5 pb-2"
      >
        <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-gray-300" aria-hidden="true" />
        <div className="flex items-center justify-around">
          {allItems.map((item) => {
            const isActive = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-label={item.label}
                title={item.label}
                className={cn(
                  'flex items-center justify-center w-11 h-11 rounded-xl transition-colors duration-150',
                  isActive ? 'bg-brand-light text-brand' : 'text-ink-secondary'
                )}
              >
                {item.icon}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
