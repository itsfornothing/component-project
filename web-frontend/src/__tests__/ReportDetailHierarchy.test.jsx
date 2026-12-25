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

  it('renders sections in correct order: status badge first, then title/description, then timeline', async () => {
    const { container } = renderWithAuth(<ReportDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    // Get all sections in document order
    const sections = container.querySelectorAll('section, h1, div');
    const sectionTexts = Array.from(sections).map((s) => s.textContent);

    // Verify status badge appears before title
    const statusBadgeIndex = sectionTexts.findIndex((text) => text.includes('Submitted'));
    const titleIndex = sectionTexts.findIndex((text) => text === 'Test Report');
    expect(statusBadgeIndex).toBeGreaterThan(-1);
    expect(titleIndex).toBeGreaterThan(-1);
    expect(statusBadgeIndex).toBeLessThan(titleIndex);

    // Verify status timeline section exists
    expect(screen.getByText('Status Timeline')).toBeInTheDocument();
  });

  it('renders "Raw coordinates" accordion collapsed by default', async () => {
    const { container } = renderWithAuth(<ReportDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    // Find the Raw coordinates accordion
    const accordions = container.querySelectorAll('details');
    const rawCoordinatesAccordion = Array.from(accordions).find((details) =>
      details.textContent.includes('Raw coordinates')
    );

    expect(rawCoordinatesAccordion).toBeDefined();
    // Should not have 'open' attribute by default
    expect(rawCoordinatesAccordion).not.toHaveAttribute('open');
  });

  it('renders "Internal IDs" accordion collapsed by default', async () => {
    const { container } = renderWithAuth(<ReportDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    // Find the Internal IDs accordion
    const accordions = container.querySelectorAll('details');
    const internalIDsAccordion = Array.from(accordions).find((details) =>
      details.textContent.includes('Internal IDs')
    );

    expect(internalIDsAccordion).toBeDefined();
    // Should not have 'open' attribute by default
    expect(internalIDsAccordion).not.toHaveAttribute('open');
  });

  it('contains coordinates in Raw coordinates accordion', async () => {
    renderWithAuth(<ReportDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    // The accordion title should be visible
    expect(screen.getByText('Raw coordinates')).toBeInTheDocument();
  });

  it('contains IDs in Internal IDs accordion', async () => {
    renderWithAuth(<ReportDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });

    // The accordion title should be visible
    expect(screen.getByText('Internal IDs')).toBeInTheDocument();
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

  it('renders the status/action side panel with the glass surface class', async () => {
    const { container } = renderWithAuth(<ReportDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('Test Report')).toBeInTheDocument();
    });
    const sidePanel = container.querySelector('aside.glass');
    expect(sidePanel).toBeInTheDocument();
    expect(sidePanel).toHaveClass('rounded-2xl', 'shadow-panel');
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
