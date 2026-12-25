const axios = require('axios');
const FormData = require('form-data');
const { execSync } = require('child_process');
const path = require('path');
const { waitFor } = require('./helpers/waitFor');
const { generateSmallPNG } = require('./helpers/image');

const GATEWAY_URL = 'http://localhost:8080';
const REPO_ROOT = path.resolve(__dirname, '../..');

function notificationList(response) {
  const data = response.data;
  if (Array.isArray(data)) return data;
  return (data && data.notifications) || [];
}

describe('Resilience E2E Test (Requirements 27.6)', () => {
  let citizenToken;
  let citizenEmail;
  let reportId;

  beforeAll(async () => {
    // Register and login as citizen
    citizenEmail = `resilience.${Date.now()}@civiclink.test`;

    const registerResponse = await axios.post(`${GATEWAY_URL}/api/auth/register`, {
      email: citizenEmail,
      password: 'Citizen1234!',
      fullName: 'Resilience Test Citizen',
    });

    expect(registerResponse.status).toBe(201);

    const loginResponse = await axios.post(`${GATEWAY_URL}/api/auth/login`, {
      email: citizenEmail,
      password: 'Citizen1234!',
    });

    expect(loginResponse.status).toBe(200);
    citizenToken = loginResponse.data.token;
  });

  it('demonstrates eventual consistency after notification-service restart', async () => {
    // Step 1: Stop notification-service
    console.log('Stopping notification-service...');
    execSync('docker compose stop notification-service', {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    });

    // Wait a moment for service to fully stop
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // Step 2: Submit a report while notification-service is down
    console.log('Submitting report while notification-service is down...');
    const form = new FormData();
    form.append('title', 'Resilience Test Report');
    form.append('description', 'Testing eventual consistency');
    form.append('category', 'Road Damage');
    form.append('latitude', '40.7589');
    form.append('longitude', '-73.9851');
    form.append('photo', generateSmallPNG(), {
      filename: 'resilience.png',
      contentType: 'image/png',
    });

    const submitResponse = await axios.post(`${GATEWAY_URL}/api/reports`, form, {
      headers: {
        ...form.getHeaders(),
        Authorization: `Bearer ${citizenToken}`,
      },
    });

    expect(submitResponse.status).toBe(201);
    reportId = submitResponse.data.id || submitResponse.data.report_id;
    expect(reportId).toBeDefined();
    console.log(`Report ${reportId} created while notification-service was down`);

    // Step 3: Start notification-service
    console.log('Starting notification-service...');
    execSync('docker compose start notification-service', {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    });

    // Wait for service to be healthy
    console.log('Waiting for notification-service to be healthy...');
    await waitFor(
      async () => {
        try {
          const healthResponse = await axios.get('http://localhost:3005/health', { timeout: 2000 });
          return healthResponse.status === 200;
        } catch (error) {
          return false;
        }
      },
      { timeout: 30000, interval: 2000 }
    );

    console.log('notification-service is healthy');

    // Step 4: Wait up to 60 seconds for the submission notification to appear
    console.log('Waiting for notification to appear (up to 60s)...');
    const notification = await waitFor(
      async () => {
        try {
          const response = await axios.get(`${GATEWAY_URL}/api/notifications`, {
            headers: { Authorization: `Bearer ${citizenToken}` },
          });

          const matchingNotif = notificationList(response).find(
            (n) => n.report_id === reportId && n.type === 'report.submitted'
          );

          return matchingNotif || false;
        } catch (error) {
          console.log('Error fetching notifications:', error.message);
          return false;
        }
      },
      { timeout: 60000, interval: 2000 }
    );

    expect(notification).toBeTruthy();
    expect(notification.report_id).toBe(reportId);
    expect(notification.type).toBe('report.submitted');
    console.log('Notification successfully appeared after service restart');
  });

  afterAll(async () => {
    // Ensure notification-service is running for other tests
    try {
      execSync('docker compose start notification-service', {
        cwd: REPO_ROOT,
        stdio: 'ignore',
      });
    } catch (error) {
      // Ignore errors
    }
  });
});
