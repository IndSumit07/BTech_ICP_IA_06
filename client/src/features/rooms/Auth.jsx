import { useId, useState } from 'react';
import './rooms.css';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateFields(mode, values) {
  const errors = {};
  if (mode === 'register') {
    const trimmedName = values.name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 50) {
      errors.name = 'Name must be between 2 and 50 characters';
    }
  }
  const trimmedEmail = values.email.trim();
  if (!EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = 'Enter a valid email address';
  }
  if (mode === 'register' && values.password.length < 8) {
    errors.password = 'Password must be at least 8 characters';
  } else if (mode === 'login' && values.password.length === 0) {
    errors.password = 'Password is required';
  }
  return errors;
}

export function Auth({ session, api, navigate, onSessionChange }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const headingId = useId();
  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();

  function switchMode(nextMode) {
    setMode(nextMode);
    setFieldErrors({});
    setSubmitError('');
    setStatusMessage('');
  }

  function updateField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitError('');
    setStatusMessage('');

    const errors = validateFields(mode, form);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setLoading(true);
    try {
      const endpoint = mode === 'register' ? '/auth/register' : '/auth/login';
      const body =
        mode === 'register'
          ? {
              name: form.name.trim(),
              email: form.email.trim(),
              password: form.password,
            }
          : {
              email: form.email.trim(),
              password: form.password,
            };

      const data = await api(endpoint, { method: 'POST', body });
      onSessionChange({ token: data.token, user: data.user });
      setStatusMessage(mode === 'register' ? 'Account created.' : 'Signed in.');
      if (!window.location.pathname.startsWith('/room/')) navigate('/');
    } catch (err) {
      setSubmitError(err?.message || 'Unable to complete authentication');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    setSubmitError('');
    setLoading(true);
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session even if server token already expired
    } finally {
      onSessionChange(null);
      setLoading(false);
    }
  }

  if (session?.user) {
    return (
      <section className="rooms-surface rooms-auth-wrap" aria-labelledby={headingId}>
        <h1 id={headingId} className="rooms-title">
          Signed in as {session.user.name}
        </h1>
        <p className="rooms-subtitle">Role: {session.user.role}</p>
        <div className="rooms-form" style={{ marginTop: '1rem' }}>
          <button
            type="button"
            className="rooms-btn rooms-btn-primary"
            onClick={() => navigate('/')}
          >
            Go to rooms
          </button>
          <button
            type="button"
            className="rooms-btn"
            onClick={handleLogout}
            disabled={loading}
          >
            {loading ? 'Signing out...' : 'Sign out'}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="rooms-surface rooms-auth-wrap" aria-labelledby={headingId}>
      <h1 id={headingId} className="rooms-title">
        {mode === 'login' ? 'Welcome back' : 'Create your listener account'}
      </h1>
      <p className="rooms-subtitle">
        {mode === 'login' ? 'Sign in to your PulseSync account.' : 'Create an account to start a listening room.'}
      </p>

      <div className="rooms-tabs" role="tablist" aria-label="Authentication mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          className="rooms-tab"
          onClick={() => switchMode('login')}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          className="rooms-tab"
          onClick={() => switchMode('register')}
        >
          Create account
        </button>
      </div>

      <form className="rooms-form" onSubmit={handleSubmit} noValidate>
        {submitError ? (
          <div className="rooms-alert" role="alert">
            {submitError}
          </div>
        ) : null}
        {statusMessage ? (
          <div className="rooms-status" role="status">
            {statusMessage}
          </div>
        ) : null}

        {mode === 'register' ? (
          <div className="rooms-field">
            <label className="rooms-label" htmlFor={nameId}>
              Display name
            </label>
            <input
              id={nameId}
              name="name"
              type="text"
              autoComplete="name"
              className="rooms-input"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? `${nameId}-error` : undefined}
              placeholder="Alex Rivera"
            />
            {fieldErrors.name ? (
              <p id={`${nameId}-error`} className="rooms-field-error">
                {fieldErrors.name}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="rooms-field">
          <label className="rooms-label" htmlFor={emailId}>
            Email address
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            autoComplete="email"
            className="rooms-input"
            value={form.email}
            onChange={(e) => updateField('email', e.target.value)}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? `${emailId}-error` : undefined}
            placeholder="you@example.com"
          />
          {fieldErrors.email ? (
            <p id={`${emailId}-error`} className="rooms-field-error">
              {fieldErrors.email}
            </p>
          ) : null}
        </div>

        <div className="rooms-field">
          <label className="rooms-label" htmlFor={passwordId}>
            Password
          </label>
          <input
            id={passwordId}
            name="password"
            type="password"
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            className="rooms-input"
            value={form.password}
            onChange={(e) => updateField('password', e.target.value)}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? `${passwordId}-error` : undefined}
            placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter password'}
          />
          {fieldErrors.password ? (
            <p id={`${passwordId}-error`} className="rooms-field-error">
              {fieldErrors.password}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          className="rooms-btn rooms-btn-primary"
          disabled={loading}
        >
          {loading
            ? mode === 'register'
              ? 'Creating account...'
              : 'Signing in...'
            : mode === 'register'
              ? 'Create account'
              : 'Sign in'}
        </button>
      </form>
    </section>
  );
}
