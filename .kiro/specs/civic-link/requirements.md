# Requirements Document

## Introduction

CivicLink is a component-based citizen issue reporting and public service management system. Citizens report local problems (damaged roads, water interruptions, uncollected waste, broken streetlights, blocked drainage) with a description, category, optional photo, and a map location. Administrators assign reports to departments or officers. Officers progress and resolve reports. Citizens track progress and receive notifications. Administrators and officers view filtered summaries and export PDF or Excel reports.

The system is composed of eleven components (six custom microservices, a React frontend, an API gateway, and three infrastructure services), fulfilling a university Software Component Design course requirement for at least five independently containerised components with documented provided and required interfaces.

## Glossary

- **Report**: A citizen-submitted issue record
- **Department**: A public service unit (Roads, Water, Sanitation, Electricity, Drainage)
- **Officer**: A user belonging to a department who processes reports
- **Citizen**: A registered end-user who submits and tracks reports
- **Administrator**: A privileged user who manages users, departments, assignments, and analytics
- **JWT**: JSON Web Token; a signed RS256 token issued by auth-service
- **JWKS**: JSON Web Key Set; the public-key endpoint used by other services to verify JWTs
- **Event**: An asynchronous message published to RabbitMQ
- **Status**: The lifecycle stage of a report: `Submitted`, `Assigned`, `InProgress`, `Resolved`, or `Rejected`
- **UI label mapping**: The enum value `InProgress` is displayed as "In Progress" everywhere in the UI
- **Auth_Service**: The authentication and user management microservice (port 3001)
- **Issue_Service**: The report CRUD and photo management microservice (port 3002)
- **Geo_Service**: The coordinate validation and spatial query microservice (port 3003)
- **Workflow_Service**: The department, assignment, and status state-machine microservice (port 3004)
- **Notification_Service**: The event-driven in-app and email notification microservice (port 3005)
- **Analytics_Service**: The event-fed read model, summary, and export microservice (port 3006)
- **Web_Frontend**: The React + Vite single-page application (port 3000)
- **API_Gateway**: The Nginx single entry point that routes traffic to all services (port 8080)
- **RabbitMQ**: The AMQP message broker used for asynchronous inter-service events
- **Auth_Middleware**: The shared npm library that verifies JWTs via JWKS and enforces role checks
- **Event_Contracts**: The shared npm library containing JSON Schemas and TypeScript/JSDoc types for every event plus publish/consume helpers
- **System**: CivicLink as a whole

---

## Requirements

### Requirement 1: Citizen Registration and Login (FR-AUTH-01, FR-AUTH-02, FR-AUTH-05)

**User Story:** As a citizen, I want to register with my name, email, and password and log in, so that I can submit and track reports.

#### Acceptance Criteria

1. WHEN a citizen submits a registration request with a full name, a valid email address, and a password of at least 8 and at most 72 characters, THE Auth_Service SHALL create a new user account with role `citizen` and return HTTP 201.
2. WHEN a registration request arrives with an email address that already exists in the system, THE Auth_Service SHALL return HTTP 409 with an error body containing code `EMAIL_CONFLICT`.
3. WHEN a registration request includes a `role` field in the body, THE Auth_Service SHALL ignore it and always assign role `citizen`.
4. WHEN a user submits valid credentials for an active account, THE Auth_Service SHALL return a signed RS256 JWT with a one-hour expiry containing `sub`, `role`, and `departmentId` claims, along with the user object.
5. WHEN a user submits invalid credentials (wrong password or unknown email), THE Auth_Service SHALL return HTTP 401 with a generic message that does not distinguish between the two cases.
6. WHEN a deactivated user attempts to log in, THE Auth_Service SHALL return HTTP 403.
7. WHEN a login or registration request body is malformed JSON or has the wrong Content-Type, THE Auth_Service SHALL return HTTP 400. WHEN a request is well-formed but fails field validation (missing required fields, invalid format), THE Auth_Service SHALL return HTTP 422.
8. THE Auth_Service SHALL hash every password with bcrypt at a minimum cost factor of 10 before persisting it.
9. THE Auth_Service SHALL never include a password hash in any response body.
10. Tokens issued before a user is deactivated remain valid for their remaining lifetime (up to one hour); the system accepts this window as a known limitation.

---

### Requirement 2: JWT Public Key Exposure (FR-AUTH-03)

**User Story:** As a backend service developer, I want other services to verify JWTs without calling auth-service directly, so that there is no synchronous coupling at token-verification time.

#### Acceptance Criteria

1. THE Auth_Service SHALL expose a `GET /.well-known/jwks.json` endpoint that returns the RS256 public key set in JWKS format.
2. THE Auth_Service SHALL serve this endpoint without requiring an `Authorization` header.
3. THE API_Gateway SHALL proxy requests matching `/.well-known/*` to Auth_Service without stripping the path prefix.

---

### Requirement 3: Admin User Management (FR-AUTH-04, FR-AUTH-07)

**User Story:** As an administrator, I want to create officer and admin accounts, assign officers to departments, and deactivate users, so that I can manage who has access to the system.

#### Acceptance Criteria

1. WHEN an authenticated administrator sends a user-creation request specifying role `officer` or `admin`, THE Auth_Service SHALL create the account and return HTTP 201.
2. WHEN an authenticated administrator assigns an officer to a department via `PATCH /users/{id}`, THE Auth_Service SHALL update the officer's `department_id` field, publish a `user.updated` event, and return HTTP 200.
3. WHEN an authenticated administrator changes a user's role or active flag via `PATCH /users/{id}`, THE Auth_Service SHALL apply the change, publish a `user.updated` event, and return HTTP 200.
4. WHEN an authenticated administrator deactivates a user, THE Auth_Service SHALL set the user's `is_active` flag to false, preventing future logins.
5. WHEN the Auth_Service starts for the first time and no admin account exists, THE Auth_Service SHALL seed one admin account using the `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables.
6. WHEN a non-administrator attempts a user-management action, THE Auth_Service SHALL return HTTP 403.
7. `GET /users` SHALL be proxied by the gateway under `/api/users/` (the gateway strips `/api`, forwarding `/users` to auth-service). The endpoint SHALL support `role` and `departmentId` query filters so that the assignment UI can list a department's officers. All references to this path use `/api/users/`; the `/api/auth/users/*` form is not used.

---

### Requirement 4: User Lifecycle Events (FR-AUTH-06)

**User Story:** As a notification and workflow service operator, I want to receive events whenever a user is created or updated, so that downstream services can keep contact and role data current.

#### Acceptance Criteria

1. WHEN a new user account is successfully created (via citizen registration or admin user-creation), THE Auth_Service SHALL publish a `user.registered` event to the `civiclink.events` RabbitMQ exchange containing `userId`, `email`, `fullName`, `role`, and optional `departmentId`.
2. WHEN an existing user's `department_id`, `role`, or `is_active` flag is updated by an administrator, THE Auth_Service SHALL publish a `user.updated` event containing `userId`, `email`, `fullName`, `role`, `departmentId`, and `isActive`.
3. THE Auth_Service SHALL publish each event only after the corresponding database change is successfully committed.

---

### Requirement 5: Report Submission (FR-ISS-01, FR-ISS-02, FR-ISS-03)

**User Story:** As a citizen, I want to submit a report with a title, description, category, location, and optional photo, so that my local issue is recorded and routed to the appropriate department.

#### Acceptance Criteria

1. WHEN an authenticated citizen submits a report with a title, description, category, latitude, longitude, and an optional photo, THE Issue_Service SHALL create a new report record and return HTTP 201. Only users with role `citizen` may create reports; admin and officer roles are not permitted to POST to `/reports` and SHALL receive HTTP 403.
2. WHEN a photo is supplied, THE Issue_Service SHALL accept only files whose magic bytes identify them as JPEG or PNG and whose size does not exceed 5 MB; any other file type or size SHALL result in HTTP 422.
3. WHEN a photo is supplied, THE Issue_Service SHALL strip EXIF metadata (including GPS data) from the image before storing it.
4. BEFORE saving a new report, THE Issue_Service SHALL call `POST /geo/validate` on the Geo_Service with the supplied latitude and longitude.
5. IF the Geo_Service returns `valid: false`, THEN THE Issue_Service SHALL return HTTP 422 and not persist the report.
6. IF the Geo_Service is unreachable, THEN THE Issue_Service SHALL return HTTP 503 and not persist the report.
7. WHEN a report is successfully created, THE Issue_Service SHALL set its status to `Submitted` and publish a `report.submitted` event containing `reportId`, `citizenId`, `category`, `title`, `latitude`, `longitude`, optional `addressText`, and `createdAt`. The `addressText` value is obtained from `GET /geo/reverse` called during report creation; it may be null if the reverse-geocode call fails. The Issue_Service SHALL store `addressText` in the `reports.address_text` column.
8. WHEN an unauthenticated user attempts to create a report, THE Issue_Service SHALL return HTTP 401.

---

### Requirement 6: Report Retrieval (FR-ISS-04, FR-ISS-05, FR-ISS-07, FR-ISS-08)

**User Story:** As a citizen, officer, or administrator, I want to list and view reports scoped to my role, with filtering and pagination, so that I can manage the work queue efficiently.

#### Acceptance Criteria

1. WHEN an authenticated citizen requests the reports list, THE Issue_Service SHALL return only reports created by that citizen.
2. WHEN an authenticated officer requests the reports list, THE Issue_Service SHALL return only reports whose `department_id` column matches the officer's department, using the value stored locally via consumed `report.assigned` events.
3. WHEN an authenticated administrator requests the reports list, THE Issue_Service SHALL return all reports.
4. THE Issue_Service SHALL support pagination via `page` and `limit` query parameters and filtering via `status`, `category`, `from`, and `to` date query parameters.
5. WHEN an authenticated user requests a report photo at `GET /reports/{id}/photo`, THE Issue_Service SHALL serve the photo file; a `?size=thumb` query parameter SHALL return the 200×200 thumbnail instead.
6. THE Issue_Service SHALL expose `GET /categories` returning the list of seeded category names without requiring authentication.

---

### Requirement 7: Report Department Synchronisation (FR-ISS-06 extended)

**User Story:** As a report viewer, I want the Issue_Service to reflect the latest status and department of every report, so that citizens and officers see up-to-date state without polling other services.

#### Acceptance Criteria

1. WHEN THE Issue_Service consumes a `report.status_changed` event, THE Issue_Service SHALL update the local `status` field on the matching report record.
2. WHEN THE Issue_Service consumes a `report.assigned` event, THE Issue_Service SHALL update the local `department_id` and `officer_id` fields on the matching report record.

---

### Requirement 8: Coordinate Validation (FR-GEO-01)

**User Story:** As a report submission handler, I want coordinates validated against allowed ranges and a configurable service-area bounding box, so that invalid or out-of-area reports are rejected before they are stored.

#### Acceptance Criteria

1. WHEN `POST /geo/validate` receives a latitude outside \[-90, 90\] or a longitude outside \[-180, 180\], THE Geo_Service SHALL return `{ "valid": false, "reason": "<description>" }`.
2. WHEN `POST /geo/validate` receives coordinates outside the configured `SERVICE_AREA_BBOX`, THE Geo_Service SHALL return `{ "valid": false, "reason": "outside service area" }`.
3. WHEN `POST /geo/validate` receives coordinates within the allowed range and bounding box, THE Geo_Service SHALL return `{ "valid": true }`.

---

### Requirement 9: Spatial Queries and Map Markers (FR-GEO-02, FR-GEO-04)

**User Story:** As a map viewer, I want to find reports near a point and retrieve lightweight map markers with current status, so that the interactive map shows current issues in context.

#### Acceptance Criteria

1. WHEN `GET /geo/nearby` receives `lat`, `lng`, and `radius` parameters, THE Geo_Service SHALL return all report locations stored in `report_locations` within the specified radius in metres using PostGIS.
2. WHEN `GET /geo/markers` receives an optional `bbox` and `category` query, THE Geo_Service SHALL return lightweight marker data (at minimum `reportId`, `latitude`, `longitude`, `status`) for all matching reports.
3. WHEN THE Geo_Service consumes a `report.submitted` event, THE Geo_Service SHALL insert a record into `report_locations` including `report_id`, `geom`, `address_text`, `category`, and initial `status` = `Submitted`.
4. WHEN THE Geo_Service consumes a `report.status_changed` event, THE Geo_Service SHALL update the `status` field on the matching `report_locations` row so that marker data reflects the current lifecycle state.
5. `GET /geo/markers` is public (no JWT required); it SHALL NOT return `citizen_id` or any personally identifiable field.

---

### Requirement 10: Reverse Geocoding (FR-GEO-03)

**User Story:** As a citizen filling in the new report form, I want a human-readable address for the map pin I dropped, so that I can confirm the location is correct.

#### Acceptance Criteria

1. WHEN `GET /geo/reverse` receives `lat` and `lng` parameters, THE Geo_Service SHALL return an address string.
2. THE Geo_Service SHALL check `geocode_cache` before calling the Nominatim API and return the cached result if present.
3. WHEN the Geo_Service calls the Nominatim API, THE Geo_Service SHALL include a valid `User-Agent` header and enforce a maximum rate of one request per second.
4. WHEN the Nominatim API is unavailable or rate-limited, THE Geo_Service SHALL return the coordinates formatted as a string (e.g. `"12.3456, 78.9012"`) rather than failing the request.

---

### Requirement 11: Department Management (FR-WF-01)

**User Story:** As an administrator, I want to create, read, update, and delete departments, so that I can maintain the organisational structure used for report routing.

#### Acceptance Criteria

1. WHEN an authenticated administrator sends a department creation request with a unique name and description, THE Workflow_Service SHALL persist the department and return HTTP 201.
2. WHEN an authenticated administrator updates a department, THE Workflow_Service SHALL apply the change and return HTTP 200.
3. WHEN an authenticated administrator deletes a department that has active assignments or officer users referencing it, THE Workflow_Service SHALL return HTTP 409 and not delete the department.
4. WHEN an authenticated administrator deletes a department with no active references, THE Workflow_Service SHALL delete it and return HTTP 200.
5. WHEN any authenticated user requests the department list, THE Workflow_Service SHALL return all departments.
6. WHEN a non-administrator attempts to create, update, or delete a department, THE Workflow_Service SHALL return HTTP 403.

---

### Requirement 12: Report Assignment (FR-WF-02)

**User Story:** As an administrator, I want to assign a report to a department and optionally a specific officer, so that the responsible party knows they have work to do.

#### Acceptance Criteria

1. WHEN an authenticated administrator assigns a report to a department, THE Workflow_Service SHALL create an assignment record and publish a `report.assigned` event containing `reportId`, `citizenId`, `departmentId`, `departmentName`, optional `officerId`, and `assignedBy`.
2. WHEN a report being assigned has status `Submitted`, THE Workflow_Service SHALL automatically transition the report status to `Assigned` and publish a `report.status_changed` event.
3. WHEN an administrator reassigns a report already in status `Assigned`, THE Workflow_Service SHALL create a new assignment record and publish only `report.assigned` (no status transition is needed; status remains `Assigned`). WHEN an administrator reassigns a report in status `InProgress`, THE Workflow_Service SHALL transition the status to `Assigned`, publish `report.assigned`, and publish `report.status_changed` (InProgress→Assigned).
4. WHEN an administrator attempts to assign a report whose status is `Resolved` or `Rejected`, THE Workflow_Service SHALL return HTTP 409.
5. WHEN a non-administrator attempts to assign a report, THE Workflow_Service SHALL return HTTP 403.

---

### Requirement 13: Status State Machine (FR-WF-03, FR-WF-04, FR-WF-05, FR-WF-06)

**User Story:** As an officer or administrator, I want to progress a report through defined lifecycle statuses, so that stakeholders can track resolution over time.

#### Acceptance Criteria

1. THE Workflow_Service SHALL enforce the following valid transitions via `POST /workflow/reports/:id/status` only: `Submitted→Assigned`, `Submitted→Rejected`, `Assigned→InProgress`, `Assigned→Rejected`, `InProgress→Resolved`, `InProgress→Assigned` (reassign). The `Assigned→Assigned` transition is NOT available via the status endpoint; it is only achievable via `POST /workflow/reports/:id/assign` (see Req 12.3).
2. WHEN a status transition request would violate the allowed transition table, THE Workflow_Service SHALL return HTTP 409.
3. WHEN an officer requests a status transition for a report not assigned to their officer ID or to their department, THE Workflow_Service SHALL return HTTP 403.
4. WHEN an administrator requests a status transition, THE Workflow_Service SHALL permit it for any report regardless of department assignment.
5. WHEN a status transition to `Resolved` or `Rejected` is submitted without a non-empty note, THE Workflow_Service SHALL return HTTP 422.
6. WHEN a valid status transition is applied, THE Workflow_Service SHALL record the transition in `status_history` with the actor's user ID, the note, and the timestamp, then publish a `report.status_changed` event.
7. WHEN any authenticated user with owner, officer, or admin access requests `GET /workflow/reports/{id}/history`, THE Workflow_Service SHALL return the full status timeline for that report.

---

### Requirement 14: Workflow Event Consumption (FR-WF-07)

**User Story:** As a workflow service operator, I want to maintain a local report cache populated from events, so that the officer queue can be served without synchronous calls to the Issue_Service.

#### Acceptance Criteria

1. WHEN THE Workflow_Service consumes a `report.submitted` event, THE Workflow_Service SHALL insert a record into `report_cache` containing `report_id`, `citizen_id`, `category`, and initial status `Submitted`.

---

### Requirement 15: Workflow User Data Currency (new)

**User Story:** As a workflow service operator, I want officer-to-department assignments to stay current, so that permission checks and queue queries use accurate data.

#### Acceptance Criteria

1. WHEN THE Workflow_Service consumes a `user.registered` event with `role = 'officer'`, THE Workflow_Service SHALL insert a record into its local `officers` table containing `userId`, `departmentId`, and `isActive = true`.
2. WHEN THE Workflow_Service consumes a `user.updated` event, THE Workflow_Service SHALL upsert the matching row in its local `officers` table, updating `departmentId` and `isActive`, so that permission checks and queue filtering use accurate data.
3. WHEN an administrator assigns a report to an officer, THE Workflow_Service SHALL verify that the officer exists in the local `officers` table, is active, and belongs to the target department; if any check fails, THE Workflow_Service SHALL return HTTP 422.
4. For read-only department scoping (filtering report lists and analytics), services MAY use the `departmentId` claim from the user's JWT. For assignment validation and notification fan-out, THE Workflow_Service and Notification_Service SHALL use their locally cached officer data (populated from events), not the JWT claim, because JWT claims may be up to one hour stale.

---

### Requirement 16: Notification Delivery (FR-NOT-01 to FR-NOT-05, FR-NOT-07, FR-NOT-08)

**User Story:** As a citizen or officer, I want to receive timely in-app and email notifications when report events occur, so that I am informed without manually checking the system.

#### Acceptance Criteria

1. WHEN THE Notification_Service consumes a `report.submitted` event, THE Notification_Service SHALL create an in-app notification and send a confirmation email to the submitting citizen.
2. WHEN THE Notification_Service consumes a `report.assigned` event and the event contains an `officerId`, THE Notification_Service SHALL create in-app notifications and send emails to that officer and to the submitting citizen.
3. WHEN THE Notification_Service consumes a `report.assigned` event and no `officerId` is present, THE Notification_Service SHALL create in-app notifications and send emails to all officers in the named department (using the current `user_contacts` data) and to the submitting citizen.
4. WHEN THE Notification_Service consumes a `report.status_changed` event, THE Notification_Service SHALL create an in-app notification and send an email to the submitting citizen containing the new status and any note.
4a. WHEN Notification_Service receives a `report.status_changed` event with `viaAssignment = true`, THE Notification_Service SHALL suppress the citizen notification entirely, because the concurrent `report.assigned` event already notifies the citizen of the assignment. This flag is set to `true` only when the assign endpoint emits the status change, and to `false` for all officer-initiated transitions via the status endpoint. The suppression is based on the event payload field, not on `processed_events` state, so it is not order-dependent.
5. WHEN THE Notification_Service consumes a `user.registered` event, THE Notification_Service SHALL store the user's contact information in `user_contacts` and send a welcome email.
6. WHEN THE Notification_Service consumes a `user.updated` event, THE Notification_Service SHALL update the matching row in `user_contacts` with the new email, role, department data, and `isActive` flag. Inactive users SHALL be excluded from department-level notification fan-out.
7. THE Notification_Service SHALL persist every generated notification to the `notifications` table, including `recipient_user_id`, `type`, `title`, `body`, optional `report_id`, `is_read`, and `created_at`.
8. THE Notification_Service SHALL load email content from plain-text template files in a `templates/` directory, using one template file per event type.
9. WHEN an email delivery attempt fails, THE Notification_Service SHALL retry up to three times with exponential backoff (1 s, 2 s, 4 s), incrementing `email_attempts` on each attempt, and set `email_status = 'failed'` after the third failure. Email failures SHALL NOT nack or dead-letter the RabbitMQ message; the message is acknowledged once the notification rows and `processed_events` row are committed. A background retry job runs every 60 seconds and reattempts rows where `email_status IN ('pending', 'failed')` and `email_attempts < 10`; `pending` rows arise when a contact is absent at delivery time (e.g. `report.submitted` arrives before `user.registered`) and are retried until the contact exists.

---

### Requirement 17: Notification API (FR-NOT-06)

**User Story:** As a logged-in user, I want to list my notifications and mark them as read, so that I can manage my notification inbox.

#### Acceptance Criteria

1. WHEN an authenticated user requests `GET /notifications`, THE Notification_Service SHALL return only notifications belonging to that user, ordered by creation date descending.
2. WHEN an authenticated user requests `GET /notifications/unread-count`, THE Notification_Service SHALL return the count of unread notifications for that user.
3. WHEN an authenticated user sends `PATCH /notifications/{id}/read` for a notification that belongs to them, THE Notification_Service SHALL set `is_read` to true and return HTTP 200.
4. WHEN a user attempts to mark another user's notification as read, THE Notification_Service SHALL return HTTP 404 (without revealing that the notification belongs to another user).

---

### Requirement 18: Analytics Read Model (FR-AN-01, FR-AN-02, FR-AN-03)

**User Story:** As an administrator or officer, I want to view filtered summaries and paginated report lists derived from event data, so that I can understand service performance without querying operational databases.

#### Acceptance Criteria

1. THE Analytics_Service SHALL populate `report_facts` exclusively from consumed RabbitMQ events (`report.submitted`, `report.assigned`, `report.status_changed`) and SHALL NOT make synchronous calls to any other service's database.
2. WHEN THE Analytics_Service processes events for the same `reportId`, it SHALL upsert `report_facts` keyed on `reportId`, using the event's `occurredAt` timestamp to resolve conflicts so that a later event never overwrites a field set by a more-recent event.
3. Average resolution time SHALL be computed as `AVG(resolved_at - created_at)` expressed in hours, counting only reports where `resolved_at IS NOT NULL`.
4. WHEN an authenticated administrator or officer requests `GET /analytics/summary` with optional `from`, `to`, `category`, `departmentId`, and `status` filters, THE Analytics_Service SHALL return totals grouped by status, by category, and by department, plus the average resolution time in hours.
5. WHEN an authenticated officer requests analytics, THE Analytics_Service SHALL restrict results to reports belonging to that officer's department.
6. WHEN an authenticated administrator requests analytics, THE Analytics_Service SHALL return results across all departments.
7. WHEN an authenticated administrator or officer requests `GET /analytics/reports`, THE Analytics_Service SHALL return the filtered, paginated list of report facts with the same role-scoping as the summary endpoint.

---

### Requirement 19: Analytics Export (FR-AN-04)

**User Story:** As an administrator or officer, I want to export a filtered report list as a PDF or Excel file, so that I can share data in standard formats outside the system.

#### Acceptance Criteria

1. WHEN an authenticated administrator or officer requests `GET /analytics/export?format=pdf` with optional filters, THE Analytics_Service SHALL return a valid PDF file download.
2. WHEN an authenticated administrator or officer requests `GET /analytics/export?format=xlsx` with optional filters, THE Analytics_Service SHALL return a valid Excel file download.
3. WHEN an unauthenticated user requests an export, THE Analytics_Service SHALL return HTTP 401.
4. WHEN a citizen-role user requests an export, THE Analytics_Service SHALL return HTTP 403.

---

### Requirement 20: Web Frontend Pages and Routing (FR-UI-01, FR-UI-04)

**User Story:** As a user, I want a web application with pages specific to my role, so that I can interact with CivicLink through a browser without accessing restricted functionality.

#### Acceptance Criteria

1. THE Web_Frontend SHALL provide the following pages: Login, Register, Citizen Dashboard, New Report, Report Detail (with status timeline), Officer Queue, Admin Users, Admin Departments, Admin Assignment, Analytics, Notifications, and Map View.
2. THE Web_Frontend SHALL restrict navigation so that citizens see only their own pages, officers see officer-scoped pages, and administrators see all pages.
3. WHEN an unauthenticated user navigates to a protected page, THE Web_Frontend SHALL redirect to the Login page.
4. WHEN an API call returns HTTP 401, THE Web_Frontend SHALL clear the stored token and redirect the user to the Login page.

---

### Requirement 21: Interactive Map (FR-UI-02, FR-UI-03)

**User Story:** As a citizen or map viewer, I want an interactive Leaflet map to pick report locations and view existing reports, so that spatial context is embedded naturally in the workflow.

#### Acceptance Criteria

1. WHEN a citizen opens the New Report page, THE Web_Frontend SHALL render a react-leaflet map where the citizen can click or drag a marker to select a location; THE Web_Frontend SHALL debounce marker-drag events by at least 500 ms before calling `GET /geo/reverse`, and SHALL display the returned address (or the raw coordinates if the reverse-geocode call fails).
2. WHEN a user opens the Map View page, THE Web_Frontend SHALL render all visible report markers on the Leaflet map, with each marker coloured by the report's current status and a popup that links to the report detail page.

---

### Requirement 22: Notification Bell and Polling (FR-UI-05)

**User Story:** As a logged-in user, I want a persistent notification bell showing unread count, so that I know when new notifications arrive without manually refreshing.

#### Acceptance Criteria

1. WHILE a user is logged in, THE Web_Frontend SHALL display a notification bell icon in the navigation header showing the current unread notification count.
2. WHILE a user is logged in, THE Web_Frontend SHALL poll `GET /notifications/unread-count` every 30 seconds and update the bell count.

---

### Requirement 23: Analytics UI and Export (FR-UI-06)

**User Story:** As an administrator or officer, I want an analytics page with filter controls, summary cards, charts, and export buttons, so that I can explore and share performance data visually.

#### Acceptance Criteria

1. THE Web_Frontend Analytics page SHALL provide filter controls for date range, category, department, and status.
2. THE Web_Frontend Analytics page SHALL display summary cards (totals by status, category, department) and at least one Recharts chart.
3. THE Web_Frontend Analytics page SHALL include Export PDF and Export Excel buttons that trigger the corresponding `GET /analytics/export` endpoint and prompt a file download.

---

### Requirement 24: Gateway Routing (FR-UI-07, NFR-API-GW)

**User Story:** As a frontend developer, I want all API calls routed through the gateway base URL from an environment variable, so that the frontend can be deployed with different backends without code changes.

#### Acceptance Criteria

1. THE Web_Frontend SHALL route all API requests to the base URL provided in the `VITE_API_BASE_URL` build argument. Because Vite bakes `VITE_*` values into the bundle at build time, this value SHALL be passed as a Docker build argument (`build args:` in `docker-compose.yml`), not as a runtime `environment:` variable.
2. THE API_Gateway SHALL strip only the `/api` prefix before forwarding to the upstream service, so that upstream services receive paths starting with the service-segment (e.g. `/auth/login`, `/reports/123`). Matching uses regex prefix rules (`^/api/<name>(/|$)`) so that `POST /api/reports` is never 301-redirected. Swagger UI routes are handled separately via `/docs/<service>/` mapped to each service's `/docs` endpoint using a regex location rule.
3. THE API_Gateway SHALL route requests as follows, stripping the listed prefix:

   | Incoming prefix | Upstream |
   |---|---|
   | `/api/auth/` | auth-service:3001 |
   | `/.well-known/` | auth-service:3001 (no strip) |
   | `/api/users/` | auth-service:3001 |
   | `/api/reports/` | issue-service:3002 |
   | `/api/categories/` | issue-service:3002 |
   | `/api/geo/` | geo-service:3003 |
   | `/api/departments/` | workflow-service:3004 |
   | `/api/workflow/` | workflow-service:3004 |
   | `/api/notifications/` | notification-service:3005 |
   | `/api/analytics/` | analytics-service:3006 |
   | `/docs/<service>/` | respective service (Swagger UI, regex rewrite) |

4. THE API_Gateway SHALL add CORS headers permitting requests from `http://localhost:3000`.

---

### Requirement 25: Event Reliability and Idempotency (Section 6 contracts)

**User Story:** As a system operator, I want all event consumers to be idempotent and to route unprocessable messages to dead-letter queues, so that duplicate deliveries and permanent failures do not cause data corruption or message loss.

#### Acceptance Criteria

1. THE System SHALL configure every RabbitMQ consumer queue as durable and bind it to the `civiclink.events` topic exchange using its routing key.
2. Each service SHALL maintain a `processed_events(event_id, processed_at)` table. WHEN a consumer receives an event, it SHALL check this table in the same database transaction as the side-effect write; IF the `eventId` is already present, THE consumer SHALL acknowledge the message and skip reprocessing.
3. WHEN a message fails processing, THE System SHALL retry it by republishing the message to the same queue with the header `x-retry` incremented (delays: 1 s, 2 s, 4 s), always acknowledging the original message. WHEN a message fails schema validation (malformed envelope), THE System SHALL route it directly to the dead-letter queue without retrying. All exchanges, queues, bindings and DLQs are predeclared in `rabbitmq/definitions.json` and re-asserted idempotently by the event-contracts library on startup.
4. WHEN a message cannot be successfully processed after three retries, THE System SHALL route it to a dead-letter queue named `<service>.dlq`.
5. THE Event_Contracts library SHALL validate the event envelope schema on both publish and consume, rejecting malformed events before they reach business logic.
6. Each service that publishes events SHALL use a transactional outbox: in the same database transaction as the business write, call `enqueue(client, routingKey, data)` from the Event_Contracts library, which validates the payload, mints a stable `eventId`, and inserts a row into a local `outbox(id BIGSERIAL, routing_key, payload, created_at, sent_at)` table. A shared relay (`startRelay`) reads unsent rows ordered by `id`, publishes them to the `civiclink.events` exchange with RabbitMQ publisher confirms, and sets `sent_at` on success. If publish fails, the row remains unsent and is retried on the next loop iteration. This guarantees at-least-once delivery without a distributed transaction.
7. Every backend service that consumes events SHALL maintain a `processed_events(event_id TEXT PRIMARY KEY, processed_at TIMESTAMPTZ)` table. This applies to ALL consumer services: issue-service, geo-service, workflow-service, notification-service, and analytics-service.

---

### Requirement 26: Course Deliverable — OpenAPI and Swagger UI (TST-03 contract)

**User Story:** As a course assessor, I want each service to expose and document its API, so that provided and required interfaces are verifiable from the running system.

#### Acceptance Criteria

1. EACH backend service SHALL contain an `openapi.yaml` file at the service root describing all its endpoints, request bodies, and response schemas.
2. EACH backend service SHALL serve Swagger UI at `GET /docs` mounted on the Express app.
3. Contract tests using `jest-openapi` SHALL validate that at least one success response per endpoint matches the `openapi.yaml` schema.

---

### Requirement 27: Course Deliverable — Testing (TST-01 to TST-06)

**User Story:** As a course assessor, I want a comprehensive test suite covering unit, API, contract, integration, end-to-end, and resilience scenarios, so that the system's correctness is demonstrable.

#### Acceptance Criteria

1. EACH service SHALL have Jest unit tests for business logic (state machine, permission checks, validation, event handlers) targeting at least 70% line coverage on `src/services/`.
2. EACH service SHALL have Supertest API tests covering every endpoint for: success case, malformed body (400), validation failure (422), unauthenticated (401), forbidden (403), and not-found (404) cases. The test suite SHALL also cover the 503 path for issue-service (geo-service unreachable) and workflow-service (issue-service unreachable on assign).
3. Contract tests SHALL validate responses against `openapi.yaml` using `jest-openapi` and validate event payloads against JSON Schemas in `libs/event-contracts`.
4. At least one integration test SHALL prove that workflow-service publishing `report.status_changed` causes notification-service to store a notification record (using Testcontainers or the Compose test profile).
5. `tests/e2e/primary-scenario.test.js` SHALL execute the following acceptance scenario end-to-end through the gateway against a running Compose stack: (1) citizen registers and receives a welcome email (verified via Mailpit HTTP API); (2) citizen submits a report with valid coordinates and receives a confirmation email; (3) admin creates an officer account assigned to a department; (4) admin assigns the report to that department and officer; officer and citizen receive assignment notifications; (5) officer transitions the report to InProgress; (6) officer resolves the report with a note; citizen receives a resolved notification and `GET /api/reports/:id` shows `Resolved`; (7) admin exports the analytics report — the PDF response starts with `%PDF` and the XLSX response starts with `PK` (zip magic bytes), both non-empty. This scenario replaces the reference to "Section 13 of the SRS" so the requirements document stands alone.
6. `tests/e2e/resilience.test.js` SHALL stop notification-service, submit a report (which must succeed), restart notification-service, and verify the notification appears.
7. Running `npm test` at repo root SHALL execute all unit and API tests. Running `npm run test:e2e` SHALL execute end-to-end tests against a running Compose stack.
8. The Jest configuration SHALL include a `coverageThreshold` of `{ global: { lines: 70 } }` to enforce the 70% line-coverage target as a hard failure.
9. `npm test` at the repo root SHALL run ESLint before unit and API tests, so that NFR-08 linting is enforced in the same command.
10. Property-based tests SHALL use `fast-check` with `fc.assert(fc.property(…))` and a minimum of 100 iterations per property (default `numRuns: 100`).

---

### Requirement 28: Course Deliverable — Containerisation (Section 11)

**User Story:** As a course assessor, I want the system to start and run entirely from Docker Compose, so that independent container-based deployment is demonstrated.

#### Acceptance Criteria

1. EACH backend service and the web frontend SHALL have a multi-stage Dockerfile using Node 20 Alpine; the frontend SHALL build with Vite and serve static files via Nginx.
2. EACH service image SHALL run as a non-root user and include a `HEALTHCHECK` instruction.
3. `docker-compose.yml` SHALL define all eleven components with `depends_on` using `condition: service_healthy` for database and broker dependencies.
4. The Postgres service SHALL use a PostGIS-enabled image and run an init script (`db-init/init.sh`) that: (a) creates `auth_db`, `issue_db`, `geo_db`, `workflow_db`, `notification_db`, and `analytics_db`, each owned by its dedicated service role; (b) runs `CREATE EXTENSION IF NOT EXISTS postgis` inside `geo_db` as the superuser; (c) creates one Postgres role per service with `LOGIN` using passwords read from environment variables, and sets each database owner to its role; (d) revokes `CONNECT` on each database from `PUBLIC` so other roles cannot connect. The init script is a shell script (`init.sh`) so it can read passwords from environment variables at runtime, avoiding hardcoded credentials in a static SQL file.
5. Named volumes SHALL be used for Postgres data and issue photo storage.
6. Running `docker compose up --build` on a clean machine SHALL start the full system to a healthy state.

---

### Requirement 29: Course Deliverable — Reuse and Documentation (Section 4, Section 16)

**User Story:** As a course assessor, I want documentation proving reuse of existing software and architectural decisions, so that the component design course criteria are met.

#### Acceptance Criteria

1. `docs/REUSE.md` SHALL list every reused component from Section 4 of the SRS, documenting its purpose and integration interface.
2. `docs/DECISIONS.md` SHALL record every architectural or implementation decision made by the agent, including the alternatives considered and the rationale.
3. `docs/diagrams/component-diagram.puml` SHALL be a UML component diagram showing all eleven components, their provided (lollipop) and required (socket) interfaces, and their dependencies on RabbitMQ and PostgreSQL.
4. `docs/diagrams/deployment-diagram.puml` SHALL be a UML deployment diagram showing containers, ports, volumes, and the Docker network.
5. `docs/diagrams/sequence-status-change.puml` SHALL be a UML sequence diagram showing the status-change flow from officer click through workflow-service, RabbitMQ, notification-service, and email delivery.
6. `README.md` SHALL include setup instructions, environment variable reference, how to run tests, and demo credentials.

---

### Requirement 30: Non-Functional Requirements (NFR-01 to NFR-09)

**User Story:** As a course assessor, I want the system to demonstrate modularity, security, resilience, performance, observability, portability, maintainability, and usability, so that it satisfies the Software Component Design course criteria.

#### Acceptance Criteria

1. THE System SHALL be structured so that no service imports source code from another service; only code in `libs/auth-middleware`, `libs/event-contracts`, and `libs/service-kit` may be shared across services. *(NFR-01)*
2. THE System SHALL configure each service to connect exclusively to its own PostgreSQL database using a dedicated per-service database role (not the superuser), and SHALL NOT allow cross-service direct database access. Per-service roles SHALL be created as database owners in `db-init/init.sh`. *(NFR-02)*
3. THE System SHALL hash all passwords, verify JWT tokens on every protected endpoint, validate all inputs at service boundaries, enforce file type (via magic-byte inspection) and size limits on uploads, and store all secrets in environment variables. *(NFR-03)*
4. WHEN the Notification_Service is unavailable, report submission SHALL still succeed because the `report.submitted` event queues in RabbitMQ; each service SHALL retry RabbitMQ connection on startup with exponential backoff starting at 1 s and capping at 30 s. *(NFR-04)*
5. List endpoints SHALL respond within 500 ms at the p95 percentile against a seeded dataset of 10,000 reports, with appropriate indexes defined in the database schema. *(NFR-05)*
5a. To verify NFR-05, the repository SHALL include a seed script (`scripts/seed-load.js` or similar) that inserts 10,000 reports into the running Compose stack and a simple load check that measures p95 response time on the list endpoints. The seed script SHALL be runnable with `npm run seed:load`.
6. THE System SHALL emit structured JSON log lines containing a correlation ID from each service, and each service SHALL expose a `GET /health` liveness endpoint returning `{ "status": "ok" }`. *(NFR-06)*
7. THE System SHALL start the full stack with a single `docker compose up --build` command on a clean machine. *(NFR-07)*
8. THE System SHALL enforce ESLint and Prettier rules configured at the repository root; CI or the test run SHALL fail if linting errors are present. *(NFR-08)*
9. THE Web_Frontend SHALL be usable at viewport widths of 360 pixels and above. *(NFR-09)*

---

## Inline Acceptance Scenario (referenced by Req 27.5)

The primary end-to-end scenario is embedded in Requirement 27.5 above. No external SRS section reference is needed; this document is self-contained.
