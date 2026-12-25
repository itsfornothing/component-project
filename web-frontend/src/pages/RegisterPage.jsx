import React, { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import api from '../services/api.js';
import CtaButton from '../components/CtaButton.jsx';

export default function RegisterPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Success message passed from a previous navigation (e.g. after register)
  const successMessage = location.state?.successMessage ?? '';

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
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
    <div className="register-page">
      <h1>Create a CivicLink account</h1>
      {successMessage && (
        <p role="status" className="success-message">
          {successMessage}
        </p>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <div>
          <label htmlFor="fullName">Full name</label>
          <input
            id="fullName"
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
            autoComplete="name"
          />
        </div>
        <div>
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </div>
        <div>
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="new-password"
            minLength={8}
          />
        </div>
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        <CtaButton
          label="Create account"
          hoverLabel="Welcome aboard!"
          disabled={loading}
          loading={loading}
        />
      </form>
      <p>
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </div>
  );
}
