import React from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

/**
 * ProtectedRoute wraps a route element and enforces authentication + role checks.
 *
 * @param {{ children: React.ReactNode, roles?: string[] }} props
 *   roles - if provided, only users whose role is in this array can access the route.
 *           An empty array or omitted prop means any authenticated user is allowed.
 */
export function ProtectedRoute({ children, roles = [] }) {
  const { isAuthenticated, user } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (roles.length > 0 && (!user || !roles.includes(user.role))) {
    return (
      <div style={{ padding: "2rem", textAlign: "center" }}>
        <h1>403 — Forbidden</h1>
        <p>You do not have permission to view this page.</p>
      </div>
    );
  }

  return children;
}

export default ProtectedRoute;
