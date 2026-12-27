import React, { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import CtaButton from '../components/CtaButton.jsx';
import Input from '../components/ui/Input.jsx';
import Card from '../components/ui/Card.jsx';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function RegisterPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Success message passed from a previous navigation (e.g. after register)
  const successMessage = location.state?.successMessage ?? '';

  function validate() {
    const errors = {};
    if (!fullName.trim()) {
      errors.fullName = 'Enter your full name.';
    }
    if (!email.trim()) {
      errors.email = 'Enter your email address.';
    } else if (!EMAIL_PATTERN.test(email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    if (!password) {
      errors.password = 'Enter a password.';
    } else if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }
    return errors;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setLoading(true);

    // Req 1.3: Never send a role field — only fullName, email, password
    try {
      await api.post('/api/auth/register', { fullName, email, password });
      navigate('/login', { state: { successMessage: 'Registration successful! Please sign in.' } });
    } catch (err) {
      const status = err.response?.status;
      const data = err.response?.data;
      const code = data?.error?.code ?? data?.code;
      const message = data?.error?.message ?? data?.message;

      if (status === 409 && code === 'EMAIL_CONFLICT') {
        setError('An account with that email address already exists.');
      } else if (status === 422) {
        setError(message || 'Please check your input and try again.');
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-8 sm:px-6 lg:px-8">
      <div className="grid w-full max-w-4xl items-center gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="hidden lg:block">
          <p className="m-0 flex items-center gap-2 text-xl font-bold tracking-tight text-brand">
            <img src="/logo.png" alt="" aria-hidden="true" className="h-9 w-9" />
            CivicLink
          </p>
          <h2 className="mb-3 mt-6 text-2xl font-bold tracking-tight text-ink">
            Report it once, follow it through
          </h2>
          <p className="m-0 max-w-sm text-base text-ink-secondary">
            Create a citizen account to submit local problems and receive updates as they are
            resolved.
          </p>
        </div>

        <Card className="w-full p-6 sm:p-8">
          <p className="m-0 flex items-center gap-2 text-xl font-bold tracking-tight text-brand lg:hidden">
            <img src="/logo.png" alt="" aria-hidden="true" className="h-9 w-9" />
            CivicLink
          </p>
          <h1 className="mb-2 mt-4 text-2xl font-bold tracking-tight text-ink lg:mt-0">
            Create a CivicLink account
          </h1>
          <p className="m-0 text-sm text-ink-secondary">
            Use your email address to get started. All fields are required.
          </p>

          {successMessage && (
            <p
              role="status"
              className="mt-4 rounded-control border border-status-Resolved-dot/40 bg-status-Resolved-bg px-3 py-2.5 text-sm text-status-Resolved-text"
            >
              {successMessage}
            </p>
          )}

          <form onSubmit={handleSubmit} noValidate className="mt-6 flex flex-col gap-4">
            <Input
              id="fullName"
              label="Full name"
              type="text"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (fieldErrors.fullName)
                  setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
              }}
              error={fieldErrors.fullName}
              required
              autoComplete="name"
            />
            <Input
              id="email"
              label="Email"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
              }}
              error={fieldErrors.email}
              required
              autoComplete="email"
            />
            <Input
              id="password"
              label="Password"
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password)
                  setFieldErrors((prev) => ({ ...prev, password: undefined }));
              }}
              error={fieldErrors.password}
              hint="At least 8 characters."
              required
              autoComplete="new-password"
              minLength={8}
            />
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-control border border-status-Rejected-dot/40 bg-status-Rejected-bg px-3 py-2.5 text-sm text-status-Rejected-text"
              >
                <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
            <CtaButton
              label="Create account"
              hoverLabel="Join CivicLink"
              disabled={loading}
              loading={loading}
              className="mt-1 w-full"
            />
          </form>

          <p className="mb-0 mt-6 text-center text-sm text-ink-secondary">
            Already have an account?{' '}
            <Link
              to="/login"
              className="font-semibold text-brand underline-offset-2 hover:text-brand-hover hover:underline"
            >
              Sign in
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}
