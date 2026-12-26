import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import Sidebar from '../components/Sidebar.jsx';
import SearchWidget from '../components/SearchWidget.jsx';
import QuickActionsModal from '../components/QuickActionsModal.jsx';
import AppLayout from '../components/AppLayout.jsx';
import MapViewPage from '../pages/MapViewPage.jsx';
import NotificationBell from '../components/NotificationBell.jsx';
import AuthContext, { AuthProvider } from '../context/AuthContext.jsx';
import api from '../services/api.js';
import { clearRecentReports, setRecentReports } from '../utils/recentReports.js';

vi.mock('../services/api.js');

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

describe('Task 30: UI design system — tokens, glass surfaces, navigation, and ⌘K', () => {
  describe('Sidebar', () => {
    it('renders only role-appropriate groups for citizen', () => {
      render(
        <BrowserRouter>
          <Sidebar role="citizen" />
        </BrowserRouter>
      );

      // Citizen should see: My reports, New report, Map, Notifications
      expect(screen.getAllByText('My reports').length).toBeGreaterThan(0);
      expect(screen.getAllByText('New report').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Map').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Notifications').length).toBeGreaterThan(0);

      // Should NOT see officer/admin items
      expect(screen.queryByText('My queue')).not.toBeInTheDocument();
      expect(screen.queryByText('All reports')).not.toBeInTheDocument();
      expect(screen.queryByText('Users')).not.toBeInTheDocument();
      expect(screen.queryByText('Departments')).not.toBeInTheDocument();
    });

    it('renders only role-appropriate groups for officer', () => {
      render(
        <BrowserRouter>
          <Sidebar role="officer" />
        </BrowserRouter>
      );

      // Officer should see: Map, My queue, Analytics, Notifications
      expect(screen.getAllByText('Map').length).toBeGreaterThan(0);
      expect(screen.getAllByText('My queue').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Analytics').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Notifications').length).toBeGreaterThan(0);

      // Should NOT see citizen-only or admin-only items
      expect(screen.queryByText('My reports')).not.toBeInTheDocument();
      expect(screen.queryByText('New report')).not.toBeInTheDocument();
      expect(screen.queryByText('All reports')).not.toBeInTheDocument();
      expect(screen.queryByText('Users')).not.toBeInTheDocument();
    });

    it('renders only role-appropriate groups for admin', () => {
      render(
        <BrowserRouter>
          <Sidebar role="admin" />
        </BrowserRouter>
      );

      // Admin should see: All reports, Map, Users, Departments, Analytics, Notifications
      expect(screen.getAllByText('All reports').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Map').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Users').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Departments').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Analytics').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Notifications').length).toBeGreaterThan(0);

      // Should NOT see citizen-only items
      expect(screen.queryByText('My reports')).not.toBeInTheDocument();
      expect(screen.queryByText('New report')).not.toBeInTheDocument();
      expect(screen.queryByText('My queue')).not.toBeInTheDocument();
    });

    it('applies active route highlight class', () => {
      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <Sidebar role="citizen" />
        </MemoryRouter>
      );

      const activeLink = screen.getAllByText('My reports')[0].closest('a');
      expect(activeLink).toHaveClass('bg-brand-light', 'text-brand', 'font-medium');
      expect(activeLink).toHaveAttribute('aria-current', 'page');
    });

    it('keeps My reports highlighted on a report detail child route', () => {
      render(
        <MemoryRouter initialEntries={['/reports/report-42']}>
          <Sidebar role="citizen" />
        </MemoryRouter>
      );

      const activeLink = screen.getAllByText('My reports')[0].closest('a');
      expect(activeLink).toHaveClass('bg-brand-light', 'text-brand');
      expect(activeLink).toHaveAttribute('aria-current', 'page');
    });

    it('keeps All reports highlighted on an admin assign child route', () => {
      render(
        <MemoryRouter initialEntries={['/admin/assign/report-42']}>
          <Sidebar role="admin" />
        </MemoryRouter>
      );

      const activeLink = screen.getAllByText('All reports')[0].closest('a');
      expect(activeLink).toHaveClass('bg-brand-light', 'text-brand');
      expect(activeLink).toHaveAttribute('aria-current', 'page');
    });

    it('collapses to an icon rail and expands again', () => {
      render(
        <MemoryRouter>
          <Sidebar role="citizen" />
        </MemoryRouter>
      );

      const aside = document.querySelector('aside');
      expect(aside).toHaveClass('lg:w-60');
      fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
      expect(aside).toHaveAttribute('data-collapsed', 'true');
      expect(aside).not.toHaveClass('lg:w-60');
      expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
      expect(aside).toHaveAttribute('data-collapsed', 'false');
      expect(aside).toHaveClass('lg:w-60');
    });
  });

  describe('SearchWidget', () => {
    it('displays platform-aware shortcut label', () => {
      const originalPlatform = navigator.platform;

      // Test Mac
      Object.defineProperty(navigator, 'platform', {
        value: 'MacIntel',
        configurable: true,
      });
      const { rerender } = render(<SearchWidget onClick={vi.fn()} />);
      expect(screen.getByText('⌘K')).toBeInTheDocument();

      // Test Windows
      Object.defineProperty(navigator, 'platform', {
        value: 'Win32',
        configurable: true,
      });
      rerender(<SearchWidget onClick={vi.fn()} />);
      expect(screen.getByText('Ctrl K')).toBeInTheDocument();

      // Restore
      Object.defineProperty(navigator, 'platform', {
        value: originalPlatform,
        configurable: true,
      });
    });

    it('calls onClick when clicked', async () => {
      const handleClick = vi.fn();
      render(<SearchWidget onClick={handleClick} />);

      const button = screen.getByRole('button', { name: /open quick actions/i });
      await userEvent.click(button);

      expect(handleClick).toHaveBeenCalledTimes(1);
    });
  });

  describe('QuickActionsModal', () => {
    const mockRecentReports = [
      { id: 'report-1', title: 'Pothole on Main St', status: 'InProgress' },
      { id: 'report-2', title: 'Broken streetlight', status: 'Submitted' },
    ];

    beforeEach(() => {
      mockNavigate.mockClear();
    });

    afterEach(() => {
      vi.clearAllMocks();
    });

    it('opens on widget click', () => {
      const { rerender } = render(
        <BrowserRouter>
          <QuickActionsModal isOpen={false} onClose={vi.fn()} recentReports={[]} />
        </BrowserRouter>
      );

      expect(screen.queryByPlaceholderText(/search reports/i)).not.toBeInTheDocument();

      rerender(
        <BrowserRouter>
          <QuickActionsModal isOpen={true} onClose={vi.fn()} recentReports={[]} />
        </BrowserRouter>
      );

      expect(screen.getByPlaceholderText(/search reports/i)).toBeInTheDocument();
    });

    it('closes on Escape keydown', async () => {
      const handleClose = vi.fn();
      render(
        <BrowserRouter>
          <QuickActionsModal isOpen={true} onClose={handleClose} recentReports={[]} />
        </BrowserRouter>
      );

      const input = screen.getByPlaceholderText(/search reports/i);
      await userEvent.type(input, '{Escape}');

      expect(handleClose).toHaveBeenCalled();
    });

    it('arrow-key navigation moves the highlighted row', async () => {
      render(
        <BrowserRouter>
          <QuickActionsModal isOpen={true} onClose={vi.fn()} recentReports={mockRecentReports} />
        </BrowserRouter>
      );

      const input = screen.getByPlaceholderText(/search reports/i);

      // First item should be highlighted by default (index 0)
      const firstReport = screen.getByText('Pothole on Main St').closest('button');
      expect(firstReport).toHaveClass('bg-brand-light');

      // Press ArrowDown
      await userEvent.type(input, '{ArrowDown}');

      // Second item should now be highlighted
      const secondReport = screen.getByText('Broken streetlight').closest('button');
      expect(secondReport).toHaveClass('bg-brand-light');
    });

    it('traps Tab focus inside the dialog, wrapping between the input and last action', () => {
      render(
        <BrowserRouter>
          <QuickActionsModal isOpen={true} onClose={vi.fn()} recentReports={mockRecentReports} />
        </BrowserRouter>
      );

      const dialog = screen.getByRole('dialog', { name: 'Quick actions' });
      const input = screen.getByPlaceholderText(/search reports/i);
      const buttons = within(dialog).getAllByRole('button');
      const lastButton = buttons[buttons.length - 1];

      lastButton.focus();
      fireEvent.keyDown(lastButton, { key: 'Tab' });
      expect(input).toHaveFocus();

      input.focus();
      fireEvent.keyDown(input, { key: 'Tab', shiftKey: true });
      expect(lastButton).toHaveFocus();
    });

    it('typing filters the RECENT list', async () => {
      render(
        <BrowserRouter>
          <QuickActionsModal isOpen={true} onClose={vi.fn()} recentReports={mockRecentReports} />
        </BrowserRouter>
      );

      const input = screen.getByPlaceholderText(/search reports/i);

      // All reports visible initially
      expect(screen.getByText('Pothole on Main St')).toBeInTheDocument();
      expect(screen.getByText('Broken streetlight')).toBeInTheDocument();

      // Type to filter
      await userEvent.type(input, 'pothole');

      // Wait for debounce (300ms)
      await waitFor(
        () => {
          expect(screen.getByText('Pothole on Main St')).toBeInTheDocument();
          expect(screen.queryByText('Broken streetlight')).not.toBeInTheDocument();
        },
        { timeout: 500 }
      );
    });

    it('clicking New report navigates to /reports/new', async () => {
      const handleClose = vi.fn();
      render(
        <BrowserRouter>
          <QuickActionsModal isOpen={true} onClose={handleClose} recentReports={[]} />
        </BrowserRouter>
      );

      const newReportButton = screen.getByText('New report').closest('button');
      await userEvent.click(newReportButton);

      expect(mockNavigate).toHaveBeenCalledWith('/reports/new');
      expect(handleClose).toHaveBeenCalled();
    });

    it('⌘N triggers navigation to /reports/new while the modal is open', () => {
      const handleClose = vi.fn();
      render(
        <BrowserRouter>
          <QuickActionsModal isOpen={true} onClose={handleClose} recentReports={[]} />
        </BrowserRouter>
      );

      const isMac = /Mac/.test(navigator.platform);
      fireEvent.keyDown(window, {
        key: 'n',
        metaKey: isMac,
        ctrlKey: !isMac,
      });

      expect(mockNavigate).toHaveBeenCalledWith('/reports/new');
      expect(handleClose).toHaveBeenCalled();
    });
  });

  describe('Glass surfaces', () => {
    it('map overlay is a solid surface, not glass', () => {
      api.get.mockResolvedValue({ data: [] });

      const { container } = render(
        <BrowserRouter>
          <MapViewPage />
        </BrowserRouter>
      );

      const overlay = container.querySelector('.map-overlay');
      expect(overlay).toBeInTheDocument();
      expect(overlay).not.toHaveClass('glass');
      expect(overlay).toHaveClass('rounded-card', 'bg-surface');
    });

    it('.glass class is present on quick actions modal', () => {
      const { container } = render(
        <BrowserRouter>
          <QuickActionsModal isOpen={true} onClose={vi.fn()} recentReports={[]} />
        </BrowserRouter>
      );

      const modal = container.querySelector('.glass');
      expect(modal).toBeInTheDocument();
    });

    it('.glass class is present on the notification drawer', async () => {
      api.get.mockImplementation((url) => {
        if (url === '/api/notifications/unread-count') {
          return Promise.resolve({ data: { count: 2 } });
        }
        if (url === '/api/notifications') {
          return Promise.resolve({ data: { notifications: [] } });
        }
        return Promise.resolve({ data: {} });
      });

      render(
        <MemoryRouter>
          <AuthContext.Provider
            value={{
              isAuthenticated: true,
              user: { sub: 'u1', role: 'citizen' },
              token: 'token',
              login: vi.fn(),
              logout: vi.fn(),
            }}
          >
            <header className="glass">
              <NotificationBell />
            </header>
          </AuthContext.Provider>
        </MemoryRouter>
      );

      expect(await screen.findByTestId('unread-count')).toHaveTextContent('2');
      await userEvent.click(screen.getByRole('button', { name: /notifications/i }));
      const drawer = await screen.findByTestId('notification-drawer');
      expect(drawer).toHaveClass('glass', 'rounded-modal', 'shadow-panel');
      // The drawer is portaled to <body> so the glass header's backdrop-filter
      // cannot become the containing block for its fixed overlay.
      expect(drawer.closest('header')).toBeNull();
      expect(drawer.closest('[data-testid="notification-drawer-overlay"]').parentElement).toBe(
        document.body
      );
    });
  });

  describe('Global keyboard shortcuts', () => {
    beforeEach(() => {
      api.get.mockResolvedValue({ data: { data: [], total: 0 } });
    });

    it('⌘K / Ctrl K opens the modal via AppLayout', async () => {
      clearRecentReports();
      setRecentReports([
        { id: 'report-cached', title: 'Cached pothole report', status: 'Submitted' },
      ]);
      const mockUser = { role: 'citizen', sub: 'user-1' };

      // Create a wrapper that provides auth context
      const Wrapper = ({ children }) => {
        const authValue = {
          user: mockUser,
          logout: vi.fn(),
          login: vi.fn(),
          isAuthenticated: true,
        };
        return (
          <BrowserRouter>
            <AuthProvider value={authValue}>{children}</AuthProvider>
          </BrowserRouter>
        );
      };

      render(
        <Wrapper>
          <AppLayout>
            <div>Content</div>
          </AppLayout>
        </Wrapper>
      );

      // Modal should not be visible initially
      expect(screen.queryByPlaceholderText(/search reports/i)).not.toBeInTheDocument();

      // AppLayout must not perform an extra fetch for the RECENT list.
      expect(api.get).not.toHaveBeenCalledWith('/api/reports', expect.anything());

      // Simulate ⌘K on Mac
      const isMac = /Mac/.test(navigator.platform);
      fireEvent.keyDown(window, {
        key: 'k',
        metaKey: isMac,
        ctrlKey: !isMac,
      });

      await waitFor(() => {
        expect(screen.getByPlaceholderText(/search reports/i)).toBeInTheDocument();
      });

      // RECENT is populated from the in-memory report cache.
      expect(screen.getByText('Cached pothole report')).toBeInTheDocument();

      clearRecentReports();
    });

    it('returns focus to the search trigger after closing the modal with Escape', async () => {
      clearRecentReports();
      const mockUser = { role: 'citizen', sub: 'user-1' };
      const Wrapper = ({ children }) => (
        <BrowserRouter>
          <AuthProvider
            value={{
              user: mockUser,
              logout: vi.fn(),
              login: vi.fn(),
              isAuthenticated: true,
            }}
          >
            {children}
          </AuthProvider>
        </BrowserRouter>
      );

      render(
        <Wrapper>
          <AppLayout>
            <div>Content</div>
          </AppLayout>
        </Wrapper>
      );

      const trigger = screen.getByRole('button', { name: /open quick actions/i });
      trigger.focus();
      fireEvent.click(trigger);

      const input = await screen.findByPlaceholderText(/search reports/i);
      await waitFor(() => expect(input).toHaveFocus());

      fireEvent.keyDown(input, { key: 'Escape' });

      await waitFor(() =>
        expect(screen.queryByPlaceholderText(/search reports/i)).not.toBeInTheDocument()
      );
      expect(trigger).toHaveFocus();
    });
  });
});
