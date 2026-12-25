const axios = require('axios');
const FormData = require('form-data');
const { waitFor } = require('./helpers/waitFor');
const { MailpitClient } = require('./helpers/mailpit');
const { generateSmallPNG } = require('./helpers/image');

const GATEWAY_URL = 'http://localhost:8080';
const ADMIN_EMAIL = 'admin@civiclink.local';
const ADMIN_PASSWORD = 'Admin1234!';

function listFrom(response, key) {
  const data = response.data;
  if (Array.isArray(data)) return data;
  return (data && data[key]) || [];
}

function notificationList(response) {
  return listFrom(response, 'notifications');
}

function departmentIdOf(department) {
  return department.id || department.department_id;
}

describe('Primary E2E Scenario (Requirements 27.5)', () => {
  let adminToken;
  let officerToken;
  let citizenToken;
  let officerId;
  let citizenEmail;
  let reportId;
  let mailpit;

  beforeAll(async () => {
    mailpit = new MailpitClient();
    // Clear any existing emails
    await mailpit.deleteAllMessages();
  });

  it('Step 1: Admin logs in with seeded credentials', async () => {
    const response = await axios.post(`${GATEWAY_URL}/api/auth/login`, {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(response.data.token).toBeDefined();
    expect(response.data.user.role).toBe('admin');

    adminToken = response.data.token;
  });

  it('Step 2: Admin reads departments and picks Roads', async () => {
    const response = await axios.get(`${GATEWAY_URL}/api/departments`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(response.status).toBe(200);
    const departments = listFrom(response, 'departments');
    expect(departments.length).toBeGreaterThan(0);

    const roadsDept = departments.find((d) => d.name === 'Roads');
    expect(roadsDept).toBeDefined();
    expect(departmentIdOf(roadsDept)).toBeDefined();
  });

  it('Step 3: Admin creates an officer in Roads and waits for officer to appear', async () => {
    // Get Roads department ID
    const deptsResponse = await axios.get(`${GATEWAY_URL}/api/departments`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const roadsDept = listFrom(deptsResponse, 'departments').find((d) => d.name === 'Roads');
    const roadsDeptId = departmentIdOf(roadsDept);

    // Create officer
    const createResponse = await axios.post(
      `${GATEWAY_URL}/api/users`,
      {
        email: `officer.${Date.now()}@civiclink.test`,
        password: 'Officer1234!',
        fullName: 'Test Officer',
        role: 'officer',
        departmentId: roadsDeptId,
      },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );

    expect(createResponse.status).toBe(201);
    expect(createResponse.data.user_id).toBeDefined();

    officerId = createResponse.data.user_id;

    // Login as officer to get token
    const loginResponse = await axios.post(`${GATEWAY_URL}/api/auth/login`, {
      email: createResponse.data.email,
      password: 'Officer1234!',
    });

    officerToken = loginResponse.data.token;

    // Wait up to 15 seconds for officer to appear in workflow's officers table
    // by confirming the officer can access their queue
    const result = await waitFor(
      async () => {
        try {
          const queueResponse = await axios.get(`${GATEWAY_URL}/api/workflow/queue`, {
            headers: { Authorization: `Bearer ${officerToken}` },
          });
          return queueResponse.status === 200;
        } catch (error) {
          return false;
        }
      },
      { timeout: 15000, interval: 1000 }
    );

    expect(result).toBe(true);
  });

  it('Step 4: Citizen registers and Mailpit shows welcome email', async () => {
    citizenEmail = `citizen.${Date.now()}@civiclink.test`;

    const registerResponse = await axios.post(`${GATEWAY_URL}/api/auth/register`, {
      email: citizenEmail,
      password: 'Citizen1234!',
      fullName: 'Test Citizen',
    });

    expect(registerResponse.status).toBe(201);

    // Login as citizen
    const loginResponse = await axios.post(`${GATEWAY_URL}/api/auth/login`, {
      email: citizenEmail,
      password: 'Citizen1234!',
    });

    citizenToken = loginResponse.data.token;

    // Wait for welcome email in Mailpit
    const welcomeEmail = await mailpit.waitForMessage(
      (msg) =>
        msg.To?.some((to) => to.Address === citizenEmail) && msg.Subject?.includes('Welcome'),
      15000
    );

    expect(welcomeEmail).toBeDefined();
  });

  it('Step 5: Citizen submits report with PNG photo; status is Submitted; confirmation email arrives', async () => {
    // Create form data with photo
    const form = new FormData();
    form.append('title', 'Pothole on Main Street');
    form.append('description', 'Large pothole causing traffic issues');
    form.append('category', 'Road Damage');
    form.append('latitude', '40.7128');
    form.append('longitude', '-74.0060');
    form.append('photo', generateSmallPNG(), {
      filename: 'photo.png',
      contentType: 'image/png',
    });

    const submitResponse = await axios.post(`${GATEWAY_URL}/api/reports`, form, {
      headers: {
        ...form.getHeaders(),
        Authorization: `Bearer ${citizenToken}`,
      },
    });

    expect(submitResponse.status).toBe(201);
    const createdId = submitResponse.data.id || submitResponse.data.report_id;
    expect(createdId).toBeDefined();

    reportId = createdId;

    // Verify status via GET
    const getResponse = await axios.get(`${GATEWAY_URL}/api/reports/${reportId}`, {
      headers: { Authorization: `Bearer ${citizenToken}` },
    });

    expect(getResponse.status).toBe(200);
    expect(getResponse.data.status).toBe('Submitted');
    expect(getResponse.data.photo_url).toMatch(/^https:\/\/res\.cloudinary\.com\//);
    expect(getResponse.data.thumb_url).toMatch(/^https:\/\/res\.cloudinary\.com\//);

    // The existing photo endpoint redirects to the Cloudinary CDN URL
    const photoResponse = await axios.get(`${GATEWAY_URL}/api/reports/${reportId}/photo`, {
      headers: { Authorization: `Bearer ${citizenToken}` },
      maxRedirects: 0,
      validateStatus: (status) => status === 302,
    });
    expect(photoResponse.headers.location).toBe(getResponse.data.photo_url);

    const thumbResponse = await axios.get(
      `${GATEWAY_URL}/api/reports/${reportId}/photo?size=thumb`,
      {
        headers: { Authorization: `Bearer ${citizenToken}` },
        maxRedirects: 0,
        validateStatus: (status) => status === 302,
      }
    );
    expect(thumbResponse.headers.location).toBe(getResponse.data.thumb_url);

    // Wait for confirmation email
    const confirmEmail = await mailpit.waitForMessage(
      (msg) =>
        msg.To?.some((to) => to.Address === citizenEmail) &&
        /submitted|received/i.test(msg.Subject || ''),
      15000
    );

    expect(confirmEmail).toBeDefined();
  });

  it('Step 6: Admin assigns report to Roads and officer; notifications appear', async () => {
    // Get Roads department ID
    const deptsResponse = await axios.get(`${GATEWAY_URL}/api/departments`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const roadsDept = listFrom(deptsResponse, 'departments').find((d) => d.name === 'Roads');

    // Assign report (retry up to 15s if 422 because officer may still be populating via event)
    const assignResult = await waitFor(
      async () => {
        try {
          const assignResponse = await axios.post(
            `${GATEWAY_URL}/api/workflow/reports/${reportId}/assign`,
            {
              departmentId: departmentIdOf(roadsDept),
              officerId: officerId,
            },
            { headers: { Authorization: `Bearer ${adminToken}` } }
          );
          return assignResponse.status === 201;
        } catch (error) {
          if (error.response?.status === 422) {
            return false; // Retry
          }
          throw error;
        }
      },
      { timeout: 15000, interval: 1000 }
    );

    expect(assignResult).toBe(true);

    // Check notifications for officer
    const officerNotifs = await waitFor(
      async () => {
        const response = await axios.get(`${GATEWAY_URL}/api/notifications`, {
          headers: { Authorization: `Bearer ${officerToken}` },
        });
        const notifications = notificationList(response);
        const hasAssignmentNotif = notifications.some(
          (n) => n.report_id === reportId && n.type === 'report.assigned'
        );
        return hasAssignmentNotif ? notifications : false;
      },
      { timeout: 15000, interval: 1000 }
    );

    expect(officerNotifs).toBeTruthy();

    // Check notifications for citizen
    const citizenNotifs = await waitFor(
      async () => {
        const response = await axios.get(`${GATEWAY_URL}/api/notifications`, {
          headers: { Authorization: `Bearer ${citizenToken}` },
        });
        const notifications = notificationList(response);
        const hasAssignmentNotif = notifications.some(
          (n) => n.report_id === reportId && n.type === 'report.assigned'
        );
        return hasAssignmentNotif ? notifications : false;
      },
      { timeout: 15000, interval: 1000 }
    );

    expect(citizenNotifs).toBeTruthy();
  });

  it('Step 7: Officer transitions to InProgress then Resolved; citizen has Resolved notification; GET shows Resolved', async () => {
    // Transition to InProgress
    const inProgressResponse = await axios.post(
      `${GATEWAY_URL}/api/workflow/reports/${reportId}/status`,
      {
        toStatus: 'InProgress',
        note: 'Working on this issue',
      },
      { headers: { Authorization: `Bearer ${officerToken}` } }
    );

    expect(inProgressResponse.status).toBe(200);

    // Transition to Resolved
    const resolvedResponse = await axios.post(
      `${GATEWAY_URL}/api/workflow/reports/${reportId}/status`,
      {
        toStatus: 'Resolved',
        note: 'Pothole has been filled',
      },
      { headers: { Authorization: `Bearer ${officerToken}` } }
    );

    expect(resolvedResponse.status).toBe(200);

    // Wait for citizen to have Resolved notification
    const resolvedNotif = await waitFor(
      async () => {
        const response = await axios.get(`${GATEWAY_URL}/api/notifications`, {
          headers: { Authorization: `Bearer ${citizenToken}` },
        });
        const notifications = notificationList(response);
        const hasResolvedNotif = notifications.some(
          (n) =>
            n.report_id === reportId &&
            (n.type === 'report.status_changed' || n.body?.includes('Resolved'))
        );
        return hasResolvedNotif ? notifications : false;
      },
      { timeout: 15000, interval: 1000 }
    );

    expect(resolvedNotif).toBeTruthy();

    // Verify GET /api/reports/:id shows Resolved
    const getResponse = await axios.get(`${GATEWAY_URL}/api/reports/${reportId}`, {
      headers: { Authorization: `Bearer ${citizenToken}` },
    });

    expect(getResponse.status).toBe(200);
    expect(getResponse.data.status).toBe('Resolved');
  });

  it('Step 8: Citizen calling POST /api/workflow/reports/:id/status returns 403', async () => {
    try {
      await axios.post(
        `${GATEWAY_URL}/api/workflow/reports/${reportId}/status`,
        {
          toStatus: 'Rejected',
          note: 'Attempting to change status as citizen',
        },
        { headers: { Authorization: `Bearer ${citizenToken}` } }
      );
      throw new Error('Expected 403 but request succeeded');
    } catch (error) {
      expect(error.response.status).toBe(403);
    }
  });

  it('Step 9: Admin GET /api/analytics/summary counts ≥1 resolved report', async () => {
    // Wait for analytics to process events
    const summaryData = await waitFor(
      async () => {
        const response = await axios.get(`${GATEWAY_URL}/api/analytics/summary`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        });

        // Check if we have at least one resolved report
        const hasResolvedCount =
          response.data.byStatus?.some((s) => s.status === 'Resolved' && s.count >= 1) ||
          response.data.totalResolved >= 1;

        return hasResolvedCount ? response.data : false;
      },
      { timeout: 15000, interval: 1000 }
    );

    expect(summaryData).toBeTruthy();
  });

  it('Step 10: Admin GET /api/analytics/export?format=pdf returns PDF', async () => {
    const response = await axios.get(`${GATEWAY_URL}/api/analytics/export?format=pdf`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      responseType: 'arraybuffer',
    });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/pdf');

    const buffer = Buffer.from(response.data);
    expect(buffer.length).toBeGreaterThan(0);

    // Check PDF magic bytes: %PDF
    const pdfHeader = buffer.slice(0, 4).toString('ascii');
    expect(pdfHeader).toBe('%PDF');
  });

  it('Step 11: Admin GET /api/analytics/export?format=xlsx returns Excel file', async () => {
    const response = await axios.get(`${GATEWAY_URL}/api/analytics/export?format=xlsx`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      responseType: 'arraybuffer',
    });

    expect(response.status).toBe(200);
    expect(
      response.headers['content-type'].includes('spreadsheet') ||
        response.headers['content-type'].includes('application/vnd.openxmlformats')
    ).toBe(true);

    const buffer = Buffer.from(response.data);
    expect(buffer.length).toBeGreaterThan(0);

    // Check ZIP magic bytes (Excel is a ZIP): PK
    const zipHeader = buffer.slice(0, 2).toString('ascii');
    expect(zipHeader).toBe('PK');
  });
});
