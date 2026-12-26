import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import ReportDetailPage from '../pages/ReportDetailPage.jsx';
import AuthContext from '../context/AuthContext.jsx';
import api from '../services/api.js';

// Mock API
vi.mock('../services/api.js');

// Mock useAuthedImage hook
vi.mock('../hooks/useAuthedImage.js', () => ({
  useAuthedImage: () => ({ src: null, loading: false }),
}));

// Mock react-router-dom useParams
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useParams: () => ({ id: 'test-report-id' }),
  };
});

const mockReport = {
  id: 'test-report-id',
  title: 'Test Report',
  description: 'Test description',
  category: 'Road Damage',
  latitude: 51.505,
  longitude: -0.09,
  address_text: '123 Test St',
  status: 'Submitted',
  citizen_id: 'citizen-123',
  department_id: 'dept-123',
  officer_id: 'officer-123',
  created_at: '2024-01-01T00:00:00Z',
  photo_url: null,
  thumb_url: null,
};

const mockHistory = [
  {
    id: 'history-1',
    from_status: 'Submitted',
    to_status: 'Assigned',
    note: 'Assigned to department',
    changed_at: '2024-01-02T00:00:00Z',
  },
];

const renderWithAuth = (component, role = 'citizen') => {
  const mockUser = { sub: 'user-123', role, departmentId: 'dept-123' };

  return render(
    <BrowserRouter>
      <AuthContext.Provider
        value={{ user: mockUser, token: 'test-token', login: vi.fn(), logout: vi.fn() }}
      >
        {component}
      </AuthContext.Provider>
    </BrowserRouter>
  );
};

describe('ReportDetailPage Hierarchy', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Mock successful API responses
    api.get.mockImplementation((url) => {
      if (url.includes('/history')) {
        return Promise.resolve({ data: mockHistory });
      }
      return Promise.resolve({ data: mockReport });
    });
  });

  it('renders sections in reading order: title, then status/next action, then description, then timeline', async () => {
    renderWithAuth(<ReportDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    const title = screen.getByRole('heading', { name: 'Test Report' });
    const statusSection = screen.getByRole('region', { name: 'Status and next action' });
    const description = screen.getByRole('heading', { name: 'Description' });
    const timeline = screen.getByRole('heading', { name: 'Status timeline' });

    expect(
      title.compareDocumentPosition(statusSection) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      statusSection.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      description.compareDocumentPosition(timeline) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('renders one collapsed "Technical details" accordion for coordinates and IDs', async () => {
    const { container } = renderWithAuth(<ReportDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    const accordions = Array.from(container.querySelectorAll('details'));
    const technicalDetails = accordions.find((details) =>
      details.textContent.includes('Technical details')
    );

    expect(technicalDetails).toBeDefined();
    expect(technicalDetails).not.toHaveAttribute('open');

    // The separate raw-coordinate and internal-ID accordions were combined.
    expect(accordions.some((details) => details.textContent.includes('Raw coordinates'))).toBe(
      false
    );
    expect(accordions.some((details) => details.textContent.includes('Internal IDs'))).toBe(false);
    expect(screen.getByText('Technical details')).toBeInTheDocument();
  });

  it('keeps coordinates and internal IDs inside Technical details', async () => {
    renderWithAuth(<ReportDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    const technicalDetails = screen.getByText('Technical details').closest('details');
    expect(technicalDetails).toBeInTheDocument();
    expect(technicalDetails.textContent).toContain('51.505');
    expect(technicalDetails.textContent).toContain('-0.09');
    expect(technicalDetails.textContent).toContain('test-report-id');
    expect(technicalDetails.textContent).toContain('citizen-123');
    expect(technicalDetails.textContent).toContain('dept-123');
    expect(technicalDetails.textContent).toContain('officer-123');
  });

  it('shows Update Status form for officer role', async () => {
    // Use Assigned status so officer can transition it
    const assignedReport = { ...mockReport, status: 'Assigned' };
    api.get.mockImplementation((url) => {
      if (url.includes('/history')) {
        return Promise.resolve({ data: mockHistory });
      }
      return Promise.resolve({ data: assignedReport });
    });

    renderWithAuth(<ReportDetailPage />, 'officer');

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    // Check that "Update Status" section is rendered
    // The form might have multiple "Update Status" text, so use getAllByText
    const updateStatusElements = screen.queryAllByText(/Update Status/i);
    expect(updateStatusElements.length).toBeGreaterThan(0);
  });

  it('shows Assign link for admin role', async () => {
    renderWithAuth(<ReportDetailPage />, 'admin');

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    const assignLinks = screen.getAllByText('Assign');
    // Filter to get the link (not button text)
    const assignLink = assignLinks.find((el) => el.closest('a'));
    expect(assignLink).toBeDefined();
    expect(assignLink.closest('a')).toHaveAttribute('href', '/admin/assign/test-report-id');
  });

  it('renders the status/action side panel as a solid surface, not glass', async () => {
    const { container } = renderWithAuth(<ReportDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });
    const sidePanel = screen.getByRole('region', { name: 'Status and next action' });
    expect(sidePanel).toBeInTheDocument();
    expect(sidePanel).toHaveClass('rounded-card', 'bg-surface');
    expect(sidePanel).not.toHaveClass('glass');
    expect(container.querySelector('.glass')).not.toBeInTheDocument();
  });

  it('links not-found reports back to the role home for officers and admins', async () => {
    api.get.mockRejectedValue({ response: { status: 404 } });

    const { unmount } = renderWithAuth(<ReportDetailPage />, 'officer');
    expect(await screen.findByText(/report not found or not accessible/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to my queue' })).toHaveAttribute(
      'href',
      '/queue'
    );
    unmount();

    renderWithAuth(<ReportDetailPage />, 'admin');
    expect(await screen.findByText(/report not found or not accessible/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to all reports' })).toHaveAttribute(
      'href',
      '/admin/reports'
    );
  });

  it('renders StatusBadge component instead of inline badge', async () => {
    renderWithAuth(<ReportDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    // Check for StatusBadge rendered with correct status - use getAllByText since status appears in timeline too
    const badges = screen.getAllByText('Submitted');
    expect(badges.length).toBeGreaterThan(0);

    // Should have the status badge styling on at least one
    const badgeContainers = badges.map((badge) => badge.closest('span'));
    const hasStatusBadge = badgeContainers.some(
      (container) =>
        container &&
        container.classList.contains('inline-flex') &&
        container.classList.contains('items-center')
    );
    expect(hasStatusBadge).toBe(true);
  });
});
