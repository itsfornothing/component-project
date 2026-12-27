import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import NotificationBell from './NotificationBell.jsx';
import Sidebar from './Sidebar.jsx';
import SearchWidget from './SearchWidget.jsx';
import QuickActionsModal from './QuickActionsModal.jsx';
import Button from './ui/Button.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { cn } from '../utils/cn.js';
import { getRecentReports, subscribeRecentReports } from '../utils/recentReports.js';
import { roleHome } from '../utils/roleHome.js';

/**
 * Authenticated app shell with sidebar, frosted top bar, search trigger,
 * notification drawer, and quick actions modal.
 */
export default function AppLayout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);
  const [recentReports, setRecentReports] = useState(() => getRecentReports());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const searchTriggerRef = useRef(null);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const role = user?.role;
  const homePath = roleHome(role);

  // Use the in-memory list already loaded by the dashboard (no extra fetch).
  useEffect(() => subscribeRecentReports(setRecentReports), []);

  // Global ⌘K / Ctrl K shortcut. While the modal is open, other shortcuts are
  // handled inside QuickActionsModal.
  useEffect(() => {
    const handleKeyDown = (e) => {
      const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
      const modKey = isMac ? e.metaKey : e.ctrlKey;

      if (modKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsQuickActionsOpen(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="min-h-screen bg-canvas">
      {/* Sidebar */}
      <Sidebar
        role={role}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
      />

      {/* Main content area with offset for the sidebar */}
      <div
        className={cn(
          'pb-36 transition-[padding] duration-200 md:pb-0',
          sidebarCollapsed ? 'md:pl-16' : 'md:pl-16 lg:pl-60'
        )}
      >
        {/* Frosted top bar */}
        <header className="glass sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 sm:px-6">
          <Link
            to={homePath}
            className="flex items-center gap-2 text-xl font-bold tracking-tight text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            <img src="/logo.png" alt="" aria-hidden="true" className="h-9 w-9 shrink-0" />
            CivicLink
          </Link>

          <div className="flex items-center gap-2">
            <SearchWidget ref={searchTriggerRef} onClick={() => setIsQuickActionsOpen(true)} />
            <NotificationBell />
            <Button variant="secondary" size="sm" onClick={handleLogout}>
              Log out
            </Button>
          </div>
        </header>

        {/* Main content */}
        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>

      {/* Quick Actions Modal */}
      <QuickActionsModal
        isOpen={isQuickActionsOpen}
        onClose={() => setIsQuickActionsOpen(false)}
        recentReports={recentReports}
        role={role}
        returnFocusRef={searchTriggerRef}
      />
    </div>
  );
}
