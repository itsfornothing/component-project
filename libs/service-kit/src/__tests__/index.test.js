'use strict';

const serviceKit = require('../index');

describe('service-kit index', () => {
  it('exports all public APIs', () => {
    expect(serviceKit.logger).toBeDefined();
    expect(serviceKit.correlationId).toBeDefined();
    expect(serviceKit.asyncLocalStorage).toBeDefined();
    expect(serviceKit.HttpError).toBeDefined();
    expect(serviceKit.errorHandler).toBeDefined();
    expect(serviceKit.notFound).toBeDefined();
    expect(serviceKit.healthRouter).toBeDefined();
    expect(serviceKit.httpClient).toBeDefined();
    expect(serviceKit.setAuthorization).toBeDefined();
    expect(serviceKit.runMigrations).toBeDefined();
    expect(serviceKit.connectWithBackoff).toBeDefined();
    expect(serviceKit.requireJson).toBeDefined();
  });
});
