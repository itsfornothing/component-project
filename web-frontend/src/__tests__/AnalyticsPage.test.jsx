import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AnalyticsPage, {
  filenameFromDisposition,
} from '../pages/AnalyticsPage.jsx';
import api from '../services/api.js';

vi.mock('../services/api.js', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn() },
}));

// Recharts renders at 0x0 in jsdom; stub the chart primitives.
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  BarChart: ({ children }) => <div data-testid="bar-chart">{children}</div>,
  Bar: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  CartesianGrid: () => null,
  PieChart: ({ children }) => <div data-testid="pie-chart">{children}</div>,
  Pie: () => null,
  Cell: () => null,
}));

const SUMMARY = {
  byStatus: [
    { status: 'Submitted', count: 2 },
    { status: 'Assigned', count: 1 },
    { status: 'Resolved', count: 3 },
  ],
  byCategory: [
    { category: 'Road Damage', count: 4 },
    { category: 'Water Interruption', count: 2 },
  ],
  byDepartment: [{ departmentId: 'dep-1', departmentName: 'Roads', count: 4 }],
  avgResolutionHours: 12.5,
};

const RECENT_REPORTS = {
  rows: [
    {
      reportId: 'r-1',
      title: 'Pothole on Main Street',
      category: 'Road Damage',
      status: 'Resolved',
      departmentId: 'dep-1',
      departmentName: 'Roads',
    },
  ],
  total: 1,
  page: 1,
  limit: 5,
};

function mockApi() {
  api.get.mockImplementation((url, config) => {
    if (url === '/api/departments') {
      return Promise.resolve({ data: { departments: [{ id: 'dep-1', name: 'Roads' }] } });
    }
    if (url === '/api/analytics/summary') {
      return Promise.resolve({ data: SUMMARY });
    }
    if (url === '/api/analytics/reports') {
      return Promise.resolve({ data: RECENT_REPORTS });
    }
    if (url === '/api/analytics/export') {
      const format = config?.params?.format;
      if (format === 'pdf') {
        return Promise.resolve({
          data: new Blob(['pdf-bytes'], { type: 'application/pdf' }),
          headers: {
            'content-disposition': "attachment; filename*=UTF-8''report%20jan.pdf",
          },
        });
      }
      return Promise.resolve({
        data: new Blob(['xlsx-bytes'], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        headers: { 'content-disposition': 'attachment; filename="reports.xlsx"' },
      });
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

function renderPage() {
  return render(
    <MemoryRouter>
      <AnalyticsPage />
    </MemoryRouter>
  );
}

describe('AnalyticsPage (FR-AN-02..04, FR-UI-06, Req 23.1-23.3)', () => {
  let clickSpy;
  let downloaded;

  beforeEach(() => {
    api.get.mockReset();
    mockApi();
    downloaded = undefined;

    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();

    clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function captureDownload() {
        downloaded = this.download;
      });
  });

  afterEach(() => {
    clickSpy.mockRestore();
  });

  it('renders summary cards from mocked response', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('summary-total')).toHaveTextContent('6');
    });
    expect(screen.getByTestId('summary-resolved')).toHaveTextContent('3');
    expect(screen.getByTestId('summary-avg')).toHaveTextContent('12.5 h');
    expect(screen.getByTestId('summary-departments')).toHaveTextContent('1');
    expect(api.get).toHaveBeenCalledWith('/api/analytics/summary', { params: {} });
  });

  it('renders filters in glass accordion with StatusBadge', async () => {
    renderPage();
    await screen.findByText('Pothole on Main Street');

    expect(screen.getByLabelText('Date from')).toBeInTheDocument();
    expect(screen.getByLabelText('Date to')).toBeInTheDocument();
    expect(screen.getByLabelText('Category')).toBeInTheDocument();
    expect(screen.getByLabelText('Department')).toBeInTheDocument();
    expect(screen.getByLabelText('Status')).toBeInTheDocument();
    expect(screen.getByText('Filters').closest('.glass')).toBeInTheDocument();

    const list = screen.getByTestId('recent-reports-list');
    expect(within(list).getByText('Resolved')).toBeInTheDocument();
    expect(within(list).getByText('Road Damage')).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: 'Pothole on Main Street' })).toHaveAttribute(
      'href',
      '/reports/r-1'
    );
  });

  it('sends filter params when applied', async () => {
    renderPage();
    await screen.findByRole('option', { name: 'Roads' });
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/api/analytics/summary', { params: {} });
    });
    api.get.mockClear();

    fireEvent.change(screen.getByLabelText('Date from'), {
      target: { value: '2026-01-01' },
    });
    fireEvent.change(screen.getByLabelText('Date to'), {
      target: { value: '2026-01-31' },
    });
    fireEvent.change(screen.getByLabelText('Category'), {
      target: { value: 'Road Damage' },
    });
    fireEvent.change(screen.getByLabelText('Department'), {
      target: { value: 'dep-1' },
    });
    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'Resolved' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/api/analytics/summary', {
        params: {
          from: '2026-01-01',
          to: '2026-01-31',
          category: 'Road Damage',
          departmentId: 'dep-1',
          status: 'Resolved',
        },
      });
    });
  });

  it('downloads PDF export as blob with filename from Content-Disposition', async () => {
    renderPage();
    await screen.findByTestId('summary-total');

    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }));

    await waitFor(() => {
      expect(downloaded).toBe('report jan.pdf');
    });

    expect(api.get).toHaveBeenCalledWith(
      '/api/analytics/export',
      expect.objectContaining({
        params: expect.objectContaining({ format: 'pdf' }),
        responseType: 'blob',
      })
    );
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });

  it('supports XLSX export and filename extraction', async () => {
    expect(filenameFromDisposition("attachment; filename*=UTF-8''june%20report.pdf")).toBe(
      'june report.pdf'
    );
    expect(filenameFromDisposition('attachment; filename="q1.xlsx"')).toBe('q1.xlsx');
    expect(filenameFromDisposition('', 'fallback.pdf')).toBe('fallback.pdf');

    renderPage();
    await screen.findByTestId('summary-total');

    fireEvent.click(screen.getByRole('button', { name: 'Export Excel' }));

    await waitFor(() => {
      expect(downloaded).toBe('reports.xlsx');
    });

    expect(api.get).toHaveBeenCalledWith(
      '/api/analytics/export',
      expect.objectContaining({
        params: expect.objectContaining({ format: 'xlsx' }),
        responseType: 'blob',
      })
    );
  });
});
