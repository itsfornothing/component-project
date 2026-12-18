const { validate, validateEnvelope, ValidationError } = require('../src/validator');

describe('validator', () => {
  describe('envelope validation', () => {
    it('should pass for valid envelope', () => {
      const envelope = {
        eventId: '550e8400-e29b-41d4-a716-446655440000',
        eventType: 'user.registered',
        version: 1,
        occurredAt: '2024-01-01T12:00:00Z',
        producer: 'auth-service',
        data: {},
      };

      expect(() => validateEnvelope(envelope)).not.toThrow();
    });

    it('should throw for missing eventId', () => {
      const envelope = {
        eventType: 'user.registered',
        version: 1,
        occurredAt: '2024-01-01T12:00:00Z',
        producer: 'auth-service',
        data: {},
      };

      expect(() => validateEnvelope(envelope)).toThrow(ValidationError);
      expect(() => validateEnvelope(envelope)).toThrow(/eventId/);
    });

    it('should throw for invalid UUID format', () => {
      const envelope = {
        eventId: 'not-a-uuid',
        eventType: 'user.registered',
        version: 1,
        occurredAt: '2024-01-01T12:00:00Z',
        producer: 'auth-service',
        data: {},
      };

      expect(() => validateEnvelope(envelope)).toThrow(ValidationError);
    });

    it('should throw for invalid date-time format', () => {
      const envelope = {
        eventId: '550e8400-e29b-41d4-a716-446655440000',
        eventType: 'user.registered',
        version: 1,
        occurredAt: 'not-a-date',
        producer: 'auth-service',
        data: {},
      };

      expect(() => validateEnvelope(envelope)).toThrow(ValidationError);
    });
  });

  describe('payload validation', () => {
    it('should pass for valid user.registered payload', () => {
      const data = {
        userId: '123',
        email: 'test@example.com',
        fullName: 'Test User',
        role: 'citizen',
        departmentId: null,
      };

      expect(() => validate('user.registered', data)).not.toThrow();
    });

    it('should pass for valid report.submitted payload', () => {
      const data = {
        reportId: '123',
        citizenId: '456',
        category: 'Road Damage',
        title: 'Pothole',
        latitude: 45.5,
        longitude: -73.6,
        addressText: '123 Main St',
        createdAt: '2024-01-01T12:00:00Z',
      };

      expect(() => validate('report.submitted', data)).not.toThrow();
    });

    it('should pass for report.submitted with null addressText', () => {
      const data = {
        reportId: '123',
        citizenId: '456',
        category: 'Road Damage',
        title: 'Pothole',
        latitude: 45.5,
        longitude: -73.6,
        addressText: null,
        createdAt: '2024-01-01T12:00:00Z',
      };

      expect(() => validate('report.submitted', data)).not.toThrow();
    });

    it('should pass for valid report.status_changed with viaAssignment', () => {
      const data = {
        reportId: '123',
        citizenId: '456',
        fromStatus: 'Submitted',
        toStatus: 'Assigned',
        changedBy: 'admin-123',
        note: null,
        viaAssignment: true,
      };

      expect(() => validate('report.status_changed', data)).not.toThrow();
    });

    it('should throw for report.status_changed missing citizenId', () => {
      const data = {
        reportId: '123',
        fromStatus: 'Submitted',
        toStatus: 'Assigned',
        changedBy: 'admin-123',
        note: null,
        viaAssignment: true,
      };

      expect(() => validate('report.status_changed', data)).toThrow(ValidationError);
      expect(() => validate('report.status_changed', data)).toThrow(/citizenId/);
    });

    it('should throw for unknown eventType', () => {
      expect(() => validate('unknown.event', {})).toThrow(/Unknown eventType/);
    });

    it('should throw for missing required field', () => {
      const data = {
        email: 'test@example.com',
        fullName: 'Test User',
        role: 'citizen',
      };

      expect(() => validate('user.registered', data)).toThrow(ValidationError);
      expect(() => validate('user.registered', data)).toThrow(/userId/);
    });

    it('should throw for invalid email format', () => {
      const data = {
        userId: '123',
        email: 'not-an-email',
        fullName: 'Test User',
        role: 'citizen',
      };

      expect(() => validate('user.registered', data)).toThrow(ValidationError);
    });

    it('should throw for invalid enum value', () => {
      const data = {
        userId: '123',
        email: 'test@example.com',
        fullName: 'Test User',
        role: 'invalid-role',
      };

      expect(() => validate('user.registered', data)).toThrow(ValidationError);
    });
  });
});
