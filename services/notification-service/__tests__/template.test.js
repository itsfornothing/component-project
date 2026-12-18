'use strict';

const { renderTemplate } = require('../src/services/template.service');

describe('Template rendering', () => {
  describe('user.registered template', () => {
    it('renders with valid variables', () => {
      const result = renderTemplate('user.registered', {
        fullName: 'Jane Doe',
        email: 'jane@example.com',
        role: 'citizen',
      });
      expect(result).toContain('Jane Doe');
      expect(result).toContain('jane@example.com');
      expect(result).toContain('citizen');
    });

    it('throws when a variable is missing', () => {
      expect(() =>
        renderTemplate('user.registered', {
          fullName: 'Jane Doe',
          email: 'jane@example.com',
          // role is missing
        })
      ).toThrow(/missing variables.*role/i);
    });
  });

  describe('report.submitted template', () => {
    it('renders with valid variables', () => {
      const result = renderTemplate('report.submitted', {
        fullName: 'Jane Doe',
        reportId: 'rep-123',
        title: 'Broken streetlight',
        category: 'Streetlight',
      });
      expect(result).toContain('Jane Doe');
      expect(result).toContain('rep-123');
      expect(result).toContain('Broken streetlight');
      expect(result).toContain('Streetlight');
    });

    it('throws when title is missing', () => {
      expect(() =>
        renderTemplate('report.submitted', {
          fullName: 'Jane Doe',
          reportId: 'rep-123',
          category: 'Streetlight',
          // title missing
        })
      ).toThrow(/missing variables.*title/i);
    });
  });

  describe('report.assigned.officer template', () => {
    it('renders with valid variables', () => {
      const result = renderTemplate('report.assigned.officer', {
        fullName: 'Officer Bob',
        reportId: 'rep-456',
        category: 'Drainage',
        departmentName: 'Drainage Dept',
        officerLine: ' and assigned to you personally',
      });
      expect(result).toContain('Officer Bob');
      expect(result).toContain('rep-456');
      expect(result).toContain('Drainage');
      expect(result).toContain('Drainage Dept');
    });

    it('throws when departmentName is missing', () => {
      expect(() =>
        renderTemplate('report.assigned.officer', {
          fullName: 'Officer Bob',
          reportId: 'rep-456',
          category: 'Drainage',
          officerLine: '',
          // departmentName missing
        })
      ).toThrow(/missing variables.*departmentName/i);
    });
  });

  describe('report.assigned.citizen template', () => {
    it('renders with valid variables', () => {
      const result = renderTemplate('report.assigned.citizen', {
        fullName: 'Jane Doe',
        reportId: 'rep-789',
        category: 'Road Damage',
        departmentName: 'Roads Dept',
      });
      expect(result).toContain('Jane Doe');
      expect(result).toContain('rep-789');
      expect(result).toContain('Road Damage');
      expect(result).toContain('Roads Dept');
    });

    it('throws when reportId is missing', () => {
      expect(() =>
        renderTemplate('report.assigned.citizen', {
          fullName: 'Jane Doe',
          category: 'Road Damage',
          departmentName: 'Roads Dept',
          // reportId missing
        })
      ).toThrow(/missing variables.*reportId/i);
    });
  });

  describe('report.status_changed template', () => {
    it('renders with valid variables', () => {
      const result = renderTemplate('report.status_changed', {
        fullName: 'Jane Doe',
        reportId: 'rep-321',
        category: 'Waste Collection',
        fromStatus: 'Assigned',
        toStatus: 'InProgress',
        noteLine: '',
      });
      expect(result).toContain('Jane Doe');
      expect(result).toContain('rep-321');
      expect(result).toContain('Assigned');
      expect(result).toContain('InProgress');
    });

    it('throws when fromStatus is missing', () => {
      expect(() =>
        renderTemplate('report.status_changed', {
          fullName: 'Jane Doe',
          reportId: 'rep-321',
          category: 'Waste Collection',
          toStatus: 'InProgress',
          noteLine: '',
          // fromStatus missing
        })
      ).toThrow(/missing variables.*fromStatus/i);
    });
  });

  it('throws for a non-existent template', () => {
    expect(() => renderTemplate('non.existent', {})).toThrow(/Template not found/i);
  });
});
