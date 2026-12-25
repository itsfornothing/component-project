import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import NotificationBell from './NotificationBell.jsx';
import Sidebar from './Sidebar.jsx';
import SearchWidget from './SearchWidget.jsx';
import QuickActionsModal from './QuickActionsModal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { cn } from '../utils/cn.js';
import { getRecentReports, subscribeRecentReports } from '../utils/recentReports.js';

/**
 * Authenticated app shell with sidebar, top nav bar, search widget, notification
 * bell/drawer, and quick actions modal.
 */
export default function AppLayout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);
  const [recentReports, setRecentReports] = useState(() => getRecentReports());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const role = user?.role;
  const homePath = role === 'officer' ? '/queue' : role === 'admin' ? '/admin/users' : '/dashboard';

  // Use the in-memory list already loaded by the dashboard (no extra fetch).
  useEffect(() => subscribeRecentReports(setRecentReports), []);

  // Global ⌘K / Ctrl K shortcut. While the modal is open, ⌘N and ⌘M are
  // handled inside QuickActionsModal.
  useEffect(() => {
    const handleKeyDown = (e) => {
      const isMac = /Mac|iPhone|iPod|iPad/.test(navigator.platform);
      const modKey = isMac ? e.metaKey : e.ctrlKey;

      // ⌘K / Ctrl K - open quick actions
      if (modKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsQuickActionsOpen(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="min-h-screen relative">
      {/* Fixed background gradient */}
      <div className="fixed inset-0 -z-10 bg-gradient-radial from-blue-50 via-white to-indigo-50" />

      {/* Sidebar */}
      <Sidebar
        role={role}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
      />

      {/* Main content area with offset for sidebar */}
      <div
        className={cn(
          'pb-16 md:pb-0 transition-[padding] duration-200',
          sidebarCollapsed ? 'md:pl-16' : 'md:pl-16 lg:pl-60'
        )}
      >
        {/* Top navigation bar */}
        <header className="sticky top-0 z-40 backdrop-blur-glass bg-white/80 border-b border-gray-200/50 px-4 py-3 flex items-center justify-between gap-4">
          <Link to={homePath} className="text-lg font-bold text-brand">
            CivicLink
          </Link>

          <div className="flex items-center gap-3">
            <SearchWidget onClick={() => setIsQuickActionsOpen(true)} />
            <NotificationBell />
            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors duration-150"
            >
              Log out
            </button>
          </div>
        </header>

        {/* Main content */}
        <main className="p-4 md:p-6">{children}</main>
      </div>

      {/* Quick Actions Modal */}
      <QuickActionsModal
        isOpen={isQuickActionsOpen}
        onClose={() => setIsQuickActionsOpen(false)}
        recentReports={recentReports}
      />
    </div>
  );
}
