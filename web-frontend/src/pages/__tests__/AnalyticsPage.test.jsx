import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AnalyticsPage, { filenameFromDisposition } from '../AnalyticsPage.jsx';

vi.mock('../../services/api.js', () => ({
  default: {
    get: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

vi.mock('recharts', () => {
  const Box = ({ children }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Box,
    BarChart: Box,
    PieChart: Box,
    Pie: Box,
    Bar: () => null,
    XAxis: () => null,
    YAxis: () => null,
    Tooltip: () => null,
    Legend: () => null,
    Cell: () => null,
  };
});

import api from '../../services/api.js';

const summary = {
  byStatus: [
    { status: 'Submitted', count: 2 },
    { status: 'Resolved', count: 1 },
  ],
  byCategory: [{ category: 'Roads', count: 3 }],
  byDepartment: [{ departmentId: 'dept-1', departmentName: 'Roads', count: 3 }],
  avgResolutionHours: 4.25,
};

function mockApi() {
  api.get.mockImplementation((url) => {
    if (url === '/api/analytics/summary') return Promise.resolve({ data: summary });
    if (url === '/api/analytics/export') {
      return Promise.resolve({
        data: new Blob(['%PDF-1.4 mock']),
        headers: { 'content-disposition': 'attachment; filename="civic-export.pdf"' },
      });
    }
    if (url === '/api/departments') {
      return Promise.resolve({ data: { departments: [{ id: 'dept-1', name: 'Roads' }] } });
    }
    if (url === '/api/categories') {
      return Promise.resolve({ data: [{ id: 1, name: 'Roads' }] });
    }
    if (url === '/api/analytics/reports') {
      return Promise.resolve({
        data: {
          rows: [
            {
              reportId: 'r1',
              title: 'Pothole on Main St',
              category: 'Roads',
              status: 'Resolved',
            },
          ],
          total: 1,
        },
      });
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

describe('AnalyticsPage', () => {
  let createObjectURL;
  let revokeObjectURL;
  let originalCreate;
  let originalRevoke;

  beforeEach(() => {
    vi.clearAllMocks();
    mockApi();
    originalCreate = URL.createObjectURL;
    originalRevoke = URL.revokeObjectURL;
    createObjectURL = vi.fn(() => 'blob:export-url');
    revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  });

  afterEach(() => {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  });

  it('renders summary cards from the mocked summary response', async () => {
    render(<AnalyticsPage />);
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/api/analytics/summary', { params: {} });
    });
    expect(await screen.findByText('Total reports')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Analytics summary' })).getByText('Resolved')
    ).toBeInTheDocument();
    expect(screen.getByText('Avg resolution time')).toBeInTheDocument();
    expect(screen.getByText('4.3 h')).toBeInTheDocument();
    expect(screen.getAllByText('3').length).toBeGreaterThanOrEqual(1);
  });

  it('renders filter controls inside a solid accordion sheet and statuses with StatusBadge', async () => {
    const { container } = render(<AnalyticsPage />);
    await screen.findByText('Total reports');
    const filterAccordion = container.querySelector('details');
    expect(filterAccordion).toBeInTheDocument();
    expect(filterAccordion).not.toHaveClass('glass');
    expect(filterAccordion.closest('section')).toHaveClass('rounded-card', 'bg-surface');
    expect(within(filterAccordion).getByText('Filters')).toBeInTheDocument();
    expect(within(filterAccordion).getByLabelText('Status filter')).toBeInTheDocument();

    const list = await screen.findByRole('region', { name: 'Analytics report list' });
    expect(within(list).getByText('Pothole on Main St')).toBeInTheDocument();
    const badge = within(list).getByText('Resolved');
    expect(badge.closest('span')).toHaveClass('bg-status-Resolved-bg', 'text-status-Resolved-text');
  });

  it('sends filter params when filters are applied', async () => {
    const user = userEvent.setup();
    render(<AnalyticsPage />);
    await screen.findByText('Total reports');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Status filter' }), 'Resolved');
    await user.click(screen.getByRole('button', { name: 'Apply Filters' }));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/api/analytics/summary', {
        params: { status: 'Resolved' },
      });
    });
  });

  it('downloads the PDF export as a blob with the filename from Content-Disposition', async () => {
    let downloaded = null;
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function onAnchorClick() {
        downloaded = { download: this.download, href: this.href };
      });
    const user = userEvent.setup();
    render(<AnalyticsPage />);
    await screen.findByText('Total reports');

    await user.click(screen.getByRole('button', { name: 'Export PDF' }));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/api/analytics/export', {
        params: { format: 'pdf' },
        responseType: 'blob',
      });
    });
    await waitFor(() => expect(clickSpy).toHaveBeenCalled());
    expect(downloaded).toEqual({ download: 'civic-export.pdf', href: 'blob:export-url' });
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:export-url');
    clickSpy.mockRestore();
  });

  it('supports XLSX export and filename extraction helpers', async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    api.get.mockImplementation((url) => {
      if (url === '/api/analytics/summary') return Promise.resolve({ data: summary });
      if (url === '/api/analytics/export') {
        return Promise.resolve({
          data: new Blob(['PK mock']),
          headers: { 'content-disposition': 'attachment; filename=report.xlsx' },
        });
      }
      return Promise.resolve({ data: {} });
    });
    const user = userEvent.setup();
    render(<AnalyticsPage />);
    await screen.findByText('Total reports');
    await user.click(screen.getByRole('button', { name: 'Export XLSX' }));
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/api/analytics/export', {
        params: { format: 'xlsx' },
        responseType: 'blob',
      });
    });
    expect(filenameFromDisposition('attachment; filename="export.xlsx"')).toBe('export.xlsx');
    expect(filenameFromDisposition('attachment; filename=plain.pdf')).toBe('plain.pdf');
    expect(filenameFromDisposition(null, 'fallback.pdf')).toBe('fallback.pdf');
    clickSpy.mockRestore();
  });
});
