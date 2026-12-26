import React from 'react';
import { Routes, Route } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import AppLayout from './components/AppLayout.jsx';
import HomeRedirect from './components/HomeRedirect.jsx';
import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import CitizenDashboard from './pages/CitizenDashboard.jsx';
import NewReportPage from './pages/NewReportPage.jsx';
import ReportDetailPage from './pages/ReportDetailPage.jsx';
import OfficerQueuePage from './pages/OfficerQueuePage.jsx';
import AdminUsersPage from './pages/AdminUsersPage.jsx';
import AdminDepartmentsPage from './pages/AdminDepartmentsPage.jsx';
import AdminReportsPage from './pages/AdminReportsPage.jsx';
import AdminAssignPage from './pages/AdminAssignPage.jsx';
import AnalyticsPage from './pages/AnalyticsPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';
import MapViewPage from './pages/MapViewPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

function AppPage({ roles, children }) {
  return (
    <ProtectedRoute roles={roles}>
      <AppLayout>{children}</AppLayout>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      {/* Citizen-only routes */}
      <Route
        path="/dashboard"
        element={
          <AppPage roles={['citizen']}>
            <CitizenDashboard />
          </AppPage>
        }
      />
      <Route
        path="/reports/new"
        element={
          <AppPage roles={['citizen']}>
            <NewReportPage />
          </AppPage>
        }
      />
      <Route
        path="/reports/:id"
        element={
          <AppPage roles={['citizen', 'officer', 'admin']}>
            <ReportDetailPage />
          </AppPage>
        }
      />

      {/* Officer-only routes */}
      <Route
        path="/queue"
        element={
          <AppPage roles={['officer']}>
            <OfficerQueuePage />
          </AppPage>
        }
      />

      {/* Admin-only routes */}
      <Route
        path="/admin/reports"
        element={
          <AppPage roles={['admin']}>
            <AdminReportsPage />
          </AppPage>
        }
      />
      <Route
        path="/admin/users"
        element={
          <AppPage roles={['admin']}>
            <AdminUsersPage />
          </AppPage>
        }
      />
      <Route
        path="/admin/departments"
        element={
          <AppPage roles={['admin']}>
            <AdminDepartmentsPage />
          </AppPage>
        }
      />
      <Route
        path="/admin/assign/:id"
        element={
          <AppPage roles={['admin']}>
            <AdminAssignPage />
          </AppPage>
        }
      />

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

      {/* Root redirect by role, then catch-all 404 */}
      <Route path="/" element={<HomeRedirect />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
