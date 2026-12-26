import React from 'react';
import { Navigate } from 'react-router-dom';
import { ShieldExclamationIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../context/AuthContext.jsx';
import { ButtonLink } from './ui/Button.jsx';
import { roleHome, roleHomeActionLabel } from '../utils/roleHome.js';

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
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
        <div className="w-full max-w-lg rounded-card border border-line bg-surface p-8 text-center">
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-status-Rejected-bg text-status-Rejected-text">
            <ShieldExclamationIcon className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="m-0 text-sm font-semibold text-status-Rejected-text">403 — Forbidden</p>
          <h1 className="mb-2 mt-1 text-2xl font-bold tracking-tight text-ink">
            You don&apos;t have permission to view this page
          </h1>
          <p className="m-0 text-base text-ink-secondary">
            Your account does not have access to this area. Return to the part of CivicLink built
            for your role.
          </p>
          <div className="mt-6 flex justify-center">
            <ButtonLink to={roleHome(user?.role)}>{roleHomeActionLabel(user?.role)}</ButtonLink>
          </div>
        </div>
      </div>
    );
  }

  return children;
}

export default ProtectedRoute;
