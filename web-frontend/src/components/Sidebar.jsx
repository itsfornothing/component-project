import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BellIcon,
  ChartBarIcon,
  ChevronDoubleLeftIcon,
  ChevronDoubleRightIcon,
  ClipboardDocumentListIcon,
  BuildingOffice2Icon,
  DocumentTextIcon,
  InboxIcon,
  MapIcon,
  PlusIcon,
  UsersIcon,
} from '@heroicons/react/24/outline';
import { cn } from '../utils/cn.js';

const isReportDetail = (pathname) =>
  pathname.startsWith('/reports/') && pathname !== '/reports/new';

/**
 * Grouped, icon-labelled, collapsible sidebar.
 * 240px on lg:, 64px icon-rail on md: (and when collapsed on lg:), labelled
 * icons in a wrapped bottom bar on < md:. Groups a role never sees are dropped.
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

  const groups = [
    {
      label: 'Reports',
      items: [
        {
          path: '/dashboard',
          label: 'My reports',
          Icon: DocumentTextIcon,
          roles: ['citizen'],
          isActive: (pathname) => pathname === '/dashboard' || isReportDetail(pathname),
        },
        {
          path: '/reports/new',
          label: 'New report',
          Icon: PlusIcon,
          roles: ['citizen'],
          isActive: (pathname) => pathname === '/reports/new',
        },
        {
          path: '/admin/reports',
          label: 'All reports',
          Icon: InboxIcon,
          roles: ['admin'],
          isActive: (pathname) =>
            pathname === '/admin/reports' ||
            pathname.startsWith('/admin/assign/') ||
            isReportDetail(pathname),
        },
        {
          path: '/map',
          label: 'Map',
          Icon: MapIcon,
          roles: ['citizen', 'officer', 'admin'],
          isActive: (pathname) => pathname === '/map' || pathname.startsWith('/map/'),
        },
      ],
    },
    {
      label: 'Work',
      items: [
        {
          path: '/queue',
          label: 'My queue',
          Icon: ClipboardDocumentListIcon,
          roles: ['officer'],
          isActive: (pathname) => pathname === '/queue' || isReportDetail(pathname),
        },
      ],
    },
    {
      label: 'Administration',
      items: [
        {
          path: '/admin/users',
          label: 'Users',
          Icon: UsersIcon,
          roles: ['admin'],
          isActive: (pathname) => pathname.startsWith('/admin/users'),
        },
        {
          path: '/admin/departments',
          label: 'Departments',
          Icon: BuildingOffice2Icon,
          roles: ['admin'],
          isActive: (pathname) => pathname.startsWith('/admin/departments'),
        },
      ],
    },
    {
      label: 'Insights',
      items: [
        {
          path: '/analytics',
          label: 'Analytics',
          Icon: ChartBarIcon,
          roles: ['officer', 'admin'],
          isActive: (pathname) => pathname.startsWith('/analytics'),
        },
      ],
    },
    {
      label: 'Stay updated',
      items: [
        {
          path: '/notifications',
          label: 'Notifications',
          Icon: BellIcon,
          roles: ['citizen', 'officer', 'admin'],
          isActive: (pathname) => pathname.startsWith('/notifications'),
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
  const pathname = location.pathname;

  return (
    <>
      {/* Desktop & tablet: fixed sidebar (64px rail on md:, 240px or 64px on lg:) */}
      <aside
        className={cn(
          'hidden border-r border-line bg-surface md:fixed md:inset-y-0 md:z-30 md:flex md:flex-col md:transition-all md:duration-200',
          isCollapsed ? 'md:w-16' : 'md:w-16 lg:w-60'
        )}
        data-collapsed={isCollapsed ? 'true' : 'false'}
      >
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-2 py-4 lg:px-3">
          {visibleGroups.map((group) => (
            <div key={group.label}>
              <div
                className={cn(
                  'mb-1.5 px-3 text-xs font-semibold text-ink-secondary',
                  isCollapsed ? 'hidden' : 'hidden lg:block'
                )}
              >
                {group.label}
              </div>
              <nav className="flex flex-col gap-1" aria-label={`${group.label} navigation`}>
                {group.items.map((item) => {
                  const active = item.isActive(pathname);
                  const Icon = item.Icon;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      title={item.label}
                      className={cn(
                        'flex items-center gap-3 rounded-control px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                        isCollapsed ? 'justify-center' : 'justify-center lg:justify-start',
                        active
                          ? 'bg-brand-light font-medium text-brand'
                          : 'text-ink-secondary hover:bg-canvas hover:text-ink'
                      )}
                    >
                      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <span className={isCollapsed ? 'hidden' : 'hidden lg:inline'}>
                        {item.label}
                      </span>
                    </Link>
                  );
                })}
              </nav>
            </div>
          ))}

          <div className="mt-auto border-t border-line pt-4">
            <button
              type="button"
              onClick={toggleCollapse}
              aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden w-full items-center justify-center gap-2 rounded-control px-3 py-2 text-sm text-ink-secondary transition-colors duration-150 hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:flex"
            >
              {isCollapsed ? (
                <ChevronDoubleRightIcon className="h-5 w-5" aria-hidden="true" />
              ) : (
                <ChevronDoubleLeftIcon className="h-5 w-5" aria-hidden="true" />
              )}
              {!isCollapsed && <span>Collapse</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile: labelled icons in a wrapped bottom bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 rounded-t-card border-t border-line bg-surface px-2 pb-2 pt-1.5 md:hidden"
      >
        <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-line" aria-hidden="true" />
        <div
          className={cn(
            'grid gap-1',
            allItems.length > 4 ? 'grid-cols-3' : 'grid-cols-4'
          )}
        >
          {allItems.map((item) => {
            const active = item.isActive(pathname);
            const Icon = item.Icon;
            return (
              <Link
                key={item.path}
                to={item.path}
                title={item.label}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-control px-1 py-1.5 text-center text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  active
                    ? 'bg-brand-light font-medium text-brand'
                    : 'text-ink-secondary hover:bg-canvas hover:text-ink'
                )}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="leading-tight">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
