import React from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { ProtectedRoute } from "./components/ProtectedRoute.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import CitizenDashboard from "./pages/CitizenDashboard.jsx";
import NewReportPage from "./pages/NewReportPage.jsx";
import ReportDetailPage from "./pages/ReportDetailPage.jsx";
function OfficerQueuePage() {
  return <div>Officer Queue</div>;
}
function AdminUsersPage() {
  return <div>Admin Users</div>;
}
function AdminDepartmentsPage() {
  return <div>Admin Departments</div>;
}
function AdminAssignPage() {
  return <div>Admin Assign</div>;
}
function AnalyticsPage() {
  return <div>Analytics</div>;
}
function NotificationsPage() {
  return <div>Notifications</div>;
}
function MapViewPage() {
  return <div>Map View</div>;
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
          <ProtectedRoute roles={["citizen"]}>
            <CitizenDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/reports/new"
        element={
          <ProtectedRoute roles={["citizen"]}>
            <NewReportPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/reports/:id"
        element={
          <ProtectedRoute roles={["citizen", "officer", "admin"]}>
            <ReportDetailPage />
          </ProtectedRoute>
        }
      />

      {/* Officer-only routes */}
      <Route
        path="/queue"
        element={
          <ProtectedRoute roles={["officer"]}>
            <OfficerQueuePage />
          </ProtectedRoute>
        }
      />

      {/* Admin-only routes */}
      <Route
        path="/admin/users"
        element={
          <ProtectedRoute roles={["admin"]}>
            <AdminUsersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/departments"
        element={
          <ProtectedRoute roles={["admin"]}>
            <AdminDepartmentsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/assign/:id"
        element={
          <ProtectedRoute roles={["admin"]}>
            <AdminAssignPage />
          </ProtectedRoute>
        }
      />

      {/* Officer + Admin routes */}
      <Route
        path="/analytics"
        element={
          <ProtectedRoute roles={["officer", "admin"]}>
            <AnalyticsPage />
          </ProtectedRoute>
        }
      />

      {/* Any authenticated user */}
      <Route
        path="/notifications"
        element={
          <ProtectedRoute>
            <NotificationsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/map"
        element={
          <ProtectedRoute>
            <MapViewPage />
          </ProtectedRoute>
        }
      />

      {/* Default redirect */}
      <Route path="/" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
