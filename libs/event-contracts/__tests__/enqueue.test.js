const { enqueue } = require('../src/enqueue');

describe('enqueue', () => {
  let mockClient;

  beforeEach(() => {
    mockClient = {
      query: jest.fn().mockResolvedValue({}),
    };
    process.env.SERVICE_NAME = 'test-service';
  });

  it('should validate data and insert into outbox', async () => {
    const data = {
      userId: '123',
      email: 'test@example.com',
      fullName: 'Test User',
      role: 'citizen',
      departmentId: null,
    };

    const envelope = await enqueue(mockClient, 'user.registered', data);

    expect(envelope).toHaveProperty('eventId');
    expect(envelope.eventType).toBe('user.registered');
    expect(envelope.version).toBe(1);
    expect(envelope.producer).toBe('test-service');
    expect(envelope.data).toEqual(data);

    expect(mockClient.query).toHaveBeenCalledWith(
      'INSERT INTO outbox (routing_key, payload) VALUES ($1, $2)',
      ['user.registered', JSON.stringify(envelope)]
    );
  });

  it('should generate fresh eventId each time', async () => {
    const data = {
      userId: '123',
      email: 'test@example.com',
      fullName: 'Test User',
      role: 'citizen',
      departmentId: null,
    };

    const envelope1 = await enqueue(mockClient, 'user.registered', data);
    const envelope2 = await enqueue(mockClient, 'user.registered', data);

    expect(envelope1.eventId).not.toBe(envelope2.eventId);
  });

  it('should contain correct routing_key in outbox row', async () => {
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

    await enqueue(mockClient, 'report.submitted', data);

    const callArgs = mockClient.query.mock.calls[0];
    expect(callArgs[1][0]).toBe('report.submitted');
  });

  it('should throw ValidationError for invalid data', async () => {
    const data = {
      userId: '123',
      email: 'not-an-email',
      fullName: 'Test User',
      role: 'citizen',
    };

    await expect(enqueue(mockClient, 'user.registered', data)).rejects.toThrow();
    expect(mockClient.query).not.toHaveBeenCalled();
  });

  it('should include envelope in JSON format', async () => {
    const data = {
      userId: '123',
      email: 'test@example.com',
      fullName: 'Test User',
      role: 'citizen',
      departmentId: null,
    };

    await enqueue(mockClient, 'user.registered', data);

    const callArgs = mockClient.query.mock.calls[0];
    const payload = JSON.parse(callArgs[1][1]);

    expect(payload).toHaveProperty('eventId');
    expect(payload).toHaveProperty('eventType');
    expect(payload).toHaveProperty('version');
    expect(payload).toHaveProperty('occurredAt');
    expect(payload).toHaveProperty('producer');
    expect(payload).toHaveProperty('data');
  });
});
