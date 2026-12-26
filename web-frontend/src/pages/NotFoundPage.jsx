import React from 'react';
import { Link } from 'react-router-dom';
import { QuestionMarkCircleIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../context/AuthContext.jsx';
import AppLayout from '../components/AppLayout.jsx';
import Card from '../components/ui/Card.jsx';
import { ButtonLink } from '../components/ui/Button.jsx';
import { roleHome, roleHomeActionLabel } from '../utils/roleHome.js';

function NotFoundContent() {
  const { isAuthenticated, user } = useAuth();
  const destination = isAuthenticated ? roleHome(user?.role) : '/login';
  const actionLabel = isAuthenticated ? roleHomeActionLabel(user?.role) : 'Go to sign in';

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Card className="w-full max-w-lg p-8 text-center">
        <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-canvas text-ink-secondary">
          <QuestionMarkCircleIcon className="h-6 w-6" aria-hidden="true" />
        </span>
        <p className="m-0 text-sm font-semibold text-ink-secondary">404 — Page not found</p>
        <h1 className="mb-2 mt-1 text-2xl font-bold tracking-tight text-ink">
          We couldn&apos;t find that page
        </h1>
        <p className="m-0 text-base text-ink-secondary">
          The link may be out of date, or the page may have moved. Use the button below to get back
          to the part of CivicLink you use.
        </p>
        <div className="mt-6 flex justify-center">
          <ButtonLink to={destination}>{actionLabel}</ButtonLink>
        </div>
      </Card>
    </div>
  );
}

/**
 * Catch-all route for unknown URLs.
 * Signed-in users keep the app shell and go back to their role home; visitors
 * get a simple page with a way to sign in.
 */
export default function NotFoundPage() {
  const { isAuthenticated } = useAuth();

  if (isAuthenticated) {
    return (
      <AppLayout>
        <NotFoundContent />
      </AppLayout>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-12">
      <Link
        to="/login"
        className="mb-8 text-xl font-bold tracking-tight text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
      >
        CivicLink
      </Link>
      <NotFoundContent />
    </div>
  );
}
