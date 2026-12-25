const { waitFor } = require('./helpers/waitFor');
const { MailpitClient } = require('./helpers/mailpit');
const { generateSmallPNG } = require('./helpers/image');

describe('Helper Functions', () => {
  describe('waitFor', () => {
    it('resolves when function returns truthy value', async () => {
      let callCount = 0;
      const result = await waitFor(
        async () => {
          callCount++;
          return callCount >= 3 ? 'success' : false;
        },
        { timeout: 5000, interval: 100 }
      );

      expect(result).toBe('success');
      expect(callCount).toBe(3);
    });

    it('throws when timeout is reached', async () => {
      await expect(waitFor(async () => false, { timeout: 500, interval: 100 })).rejects.toThrow(
        'waitFor timed out after 500ms'
      );
    });

    it('continues polling despite errors', async () => {
      let callCount = 0;
      const result = await waitFor(
        async () => {
          callCount++;
          if (callCount < 3) {
            throw new Error('Not ready yet');
          }
          return 'success';
        },
        { timeout: 5000, interval: 100 }
      );

      expect(result).toBe('success');
      expect(callCount).toBeGreaterThanOrEqual(3);
    });
  });

  describe('generateSmallPNG', () => {
    it('generates a valid PNG buffer', () => {
      const png = generateSmallPNG();

      expect(Buffer.isBuffer(png)).toBe(true);
      expect(png.length).toBeGreaterThan(0);

      // Check PNG signature: 89 50 4E 47 0D 0A 1A 0A
      expect(png[0]).toBe(0x89);
      expect(png[1]).toBe(0x50);
      expect(png[2]).toBe(0x4e);
      expect(png[3]).toBe(0x47);
    });

    it('generates consistent output', () => {
      const png1 = generateSmallPNG();
      const png2 = generateSmallPNG();

      expect(png1.equals(png2)).toBe(true);
    });
  });

  describe('MailpitClient', () => {
    let client;

    beforeEach(() => {
      client = new MailpitClient('http://test.example.com');
    });

    it('creates client with default URL', () => {
      const defaultClient = new MailpitClient();
      expect(defaultClient.client.defaults.baseURL).toBe('http://localhost:8025/api/v1');
    });

    it('creates client with custom URL', () => {
      expect(client.client.defaults.baseURL).toBe('http://test.example.com');
    });

    it('has correct timeout', () => {
      expect(client.client.defaults.timeout).toBe(5000);
    });
  });
});
