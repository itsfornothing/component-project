# Task 23 — integration snippets

These files are new and self-contained; they assume the design-system branch provides
these existing modules/classes:

- `src/components/StatusBadge.jsx` (default export `StatusBadge`)
- `src/components/Accordion.jsx` (default export `Accordion`, props `title`, `defaultOpen`, children)
- `src/context/AuthContext.jsx` (`useAuth` returning `{ isAuthenticated, user, token, logout }`)
- `src/services/api.js` (axios instance with gateway baseURL + auth interceptor)
- `src/utils/statusLabel.js` (`statusLabel`)
- Tailwind tokens/classes from `design.md` (`glass`, `bg-surface-frosted`, `shadow-card`, `shadow-panel`, `bg-brand`, `text-ink-*`, `bg-status-*`)
- `src/styles.css` — append the block from `src/styles.css` in this change (map marker colours) to the existing design-system stylesheet.

## 1. `src/App.jsx` — imports

Before `export default function App()`:

```jsx
import AnalyticsPage from './pages/AnalyticsPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';
import MapViewPage from './pages/MapViewPage.jsx';
```

> **Delete the existing local stub functions** in `App.jsx` first:
> `function AnalyticsPage()`, `function NotificationsPage()`, `function MapViewPage()`.
> Otherwise the file fails to compile with
> `Identifier 'AnalyticsPage' has already been declared`.

## 2. `src/App.jsx` — routes

Replace the existing `/analytics`, `/notifications` and `/map` routes with:

```jsx
{/* Officer + Admin routes */}
<Route
  path="/analytics"
  element={
    <AppPage roles={['officer', 'admin']}>
      <AnalyticsPage />
    </AppPage>
  }
/>

{/* Any authenticated user */}
<Route
  path="/notifications"
  element={
    <AppPage>
      <NotificationsPage />
    </AppPage>
  }
/>
<Route
  path="/map"
  element={
    <AppPage>
      <MapViewPage />
    </AppPage>
  }
/>
```

> On the current `firaol` branch there is no `AppPage` yet; the design-system branch
> replaces `ProtectedRoute` with `AppPage` for its `AppLayout` routes. If the target
> branch still uses `ProtectedRoute`, wrap the same elements in
> `<ProtectedRoute roles={...}>` instead — the page components themselves are unchanged.

## 3. `AppLayout.jsx` — header bell

Inside the header's right-hand actions group (pasted reference: lines 65–67):

```jsx
<div className="flex items-center gap-3">
  <SearchWidget onClick={() => setIsQuickActionsOpen(true)} />
  <NotificationBell />
  <button type="button" onClick={handleLogout}>Log out</button>
</div>
```

Add the import at the top of `AppLayout.jsx` (adjust relative path if `AppLayout.jsx`
lives outside `src/components/`):

```jsx
import NotificationBell from './NotificationBell.jsx';
```

## 4. `src/styles.css` — map marker colours

Append to the design-system `styles.css` (pasted reference: lines 393–418):

```css
.map-marker__dot {
  display: block;
  width: 14px;
  height: 14px;
  border-radius: 9999px;
  border: 2px solid #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
  background: #6b7280;
}

.marker-status-submitted .map-marker__dot {
  background: #3b82f6; /* Blue */
}
.marker-status-assigned .map-marker__dot {
  background: #f97316; /* Orange */
}
.marker-status-inprogress .map-marker__dot {
  background: #eab308; /* Yellow */
}
.marker-status-resolved .map-marker__dot {
  background: #22c55e; /* Green */
}
.marker-status-rejected .map-marker__dot {
  background: #f43f5e; /* Red */
}
```

## Files added in this change

| File | Purpose |
| --- | --- |
| `src/components/NotificationBell.jsx` | 30 s unread-count polling, badge, glass drawer, update event |
| `src/pages/NotificationsPage.jsx` | Paginated list, click-to-mark-read with `.is-read` / `.is-unread` |
| `src/pages/AnalyticsPage.jsx` | Filters accordion, summary cards, Recharts Bar/Pie, PDF + XLSX export, recent reports |
| `src/pages/MapViewPage.jsx` | Status-coloured `divIcon` markers, popups with report links |
| `src/styles.css` | Map marker status colour block |
| `src/__tests__/NotificationBell.test.jsx` | 3 tests |
| `src/__tests__/NotificationsPage.test.jsx` | 4 tests |
| `src/__tests__/AnalyticsPage.test.jsx` | 5 tests |
| `src/__tests__/MapViewPage.test.jsx` | 3 tests |

Total: 15 tests (the paste listed 14; extra one covers `createStatusMarkerIcon` defaults).

## Notes on responses handled

- `GET /api/notifications` returns `{ notifications: [...] }` (snake_case `is_read`,
  `created_at`). Components accept either that shape or a bare array.
- `GET /api/notifications/unread-count` returns `{ count }`.
- `GET /api/analytics/summary` returns `{ byStatus, byCategory, byDepartment, avgResolutionHours }`;
  the page derives total/resolved/departments from it (also accepts explicit
  `totalReports` / `resolved` / `departments` fields if a mock/backend provides them).
- `GET /api/analytics/reports` returns `{ rows, total, page, limit }`; the page also accepts
  a bare array or `{ reports }`.
- `GET /api/geo/markers` returns `{ markers: [{ reportId, latitude, longitude, status }] }`.
  The backend currently does not include `category` or `Rejected` rows, so popups fall back
  to "Category unavailable" unless the marker payload provides `category`.
