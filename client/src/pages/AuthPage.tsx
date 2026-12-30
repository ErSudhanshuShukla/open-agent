import { useId, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api/client.ts';
import googleLogo from '../assets/google-logo.svg';
import { useAuth } from '../auth/AuthContext.tsx';
import { Icon } from '../components/Icon.tsx';
import { IconButton } from '../components/IconButton.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { passwordStrength } from '../utils/passwordStrength.ts';

type Props = { mode: 'login' | 'register' };

export function AuthPage({ mode }: Props) {
  const registerMode = mode === 'register';
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const googleResult = searchParams.get('google');
  const googleError =
    googleResult === 'unavailable'
      ? 'Google sign-in is not configured.'
      : googleResult === 'conflict'
        ? 'This email is already linked to a different Google account.'
        : googleResult === 'failed'
          ? 'Google sign-in did not complete. Please try again.'
          : '';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  function reportAuthError(reason: unknown) {
    if (reason instanceof ApiError && reason.errors.length > 0) {
      setFieldErrors(
        Object.fromEntries(
          reason.errors.filter((item) => item.field).map((item) => [item.field!, item.message]),
        ),
      );
    } else {
      setError(reason instanceof ApiError ? reason.message : 'Unable to connect. Please try again.');
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (googleError) setSearchParams({}, { replace: true });
    setError('');
    setFieldErrors({});
    setBusy(true);
    try {
      if (registerMode && (name.trim().length < 1 || name.trim().length > 60)) {
        setFieldErrors({ name: 'Name must be 1–60 characters' });
        return;
      }
      if (registerMode && (password.length < 8 || password.length > 72)) {
        setFieldErrors({ password: 'Password must be 8–72 characters' });
        return;
      }
      if (registerMode) await register(name, email, password);
      else await login(email, password);
      navigate('/chats', { replace: true });
    } catch (reason) {
      reportAuthError(reason);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="px-6 md:px-12">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between py-6">
          <Link to="/login" className="font-display text-2xl tracking-tight">
            QuietChat
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-6 pb-16 pt-4 md:px-12">
        <section
          aria-labelledby="auth-title"
          className="w-full max-w-110 rounded-panel bg-surface px-7 py-10 sm:p-12"
        >
          <h1 id="auth-title" className="font-display text-[32px] leading-tight">
            {registerMode ? 'Create your account' : 'Welcome back'}
          </h1>
          <p className="mt-2 text-sm text-muted">
            {registerMode ? 'Start a thoughtful conversation.' : 'Sign in to continue your conversations.'}
          </p>
          <a
            href="/api/auth/google"
            className="mt-8 flex h-13 items-center justify-center gap-3 rounded-full bg-field font-medium transition-colors hover:bg-hover"
          >
            <img src={googleLogo} alt="" className="size-5" />
            Continue with Google
          </a>
          <p className="my-6 text-center text-sm text-muted">or</p>
          <form onSubmit={submit} className="space-y-5">
            {registerMode && (
              <Field
                label="Name"
                error={fieldErrors.name}
                required
                minLength={1}
                maxLength={60}
                autoComplete="name"
                placeholder="Your name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
            <Field
              label="Email"
              error={fieldErrors.email}
              required
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <Field
              label="Password"
              error={fieldErrors.password}
              hint={registerMode && <PasswordHints password={password} name={name} email={email} />}
              required
              type={showPassword ? 'text' : 'password'}
              minLength={registerMode ? 8 : 1}
              maxLength={registerMode ? 72 : undefined}
              autoComplete={registerMode ? 'new-password' : 'current-password'}
              placeholder={registerMode ? 'Create a password' : 'Your password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              warning={capsLockOn ? 'Caps Lock is on' : undefined}
              onKeyDown={(event) => setCapsLockOn(event.getModifierState('CapsLock'))}
              onKeyUp={(event) => setCapsLockOn(event.getModifierState('CapsLock'))}
              onBlur={() => setCapsLockOn(false)}
              trailing={
                <IconButton
                  label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((shown) => !shown)}
                  className="focus-visible:-outline-offset-2"
                >
                  <Icon name={showPassword ? 'eye-off' : 'eye'} />
                </IconButton>
              }
            />
            {(error || googleError) && (
              <p role="alert" className="text-sm text-danger">
                {error || googleError}
              </p>
            )}
            <button
              disabled={busy}
              className="h-13 w-full rounded-full bg-accent font-medium text-accent-text transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              {busy ? 'Please wait…' : registerMode ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <p className="mt-8 text-center text-sm text-muted">
            {registerMode ? 'Already have an account? ' : 'New to QuietChat? '}
            <Link
              className="font-medium text-accent hover:underline"
              to={registerMode ? '/login' : '/register'}
            >
              {registerMode ? 'Sign in' : 'Create an account'}
            </Link>
          </p>
        </section>
      </main>
    </div>
  );
}

function PasswordHints({ password, name, email }: { password: string; name: string; email: string }) {
  const result = passwordStrength(password, name, email);
  const hints = [
    ['At least 8 characters', result.minimum],
    ['12 or more characters (recommended)', result.recommended],
    ['Avoid your name', result.avoidsName],
    ['Avoid the part of your email before @', result.avoidsEmail],
  ] as const;

  return (
    <div>
      <ul className="space-y-1" aria-label="Password hints">
        {hints.map(([text, met]) => {
          const pending = !password || met === null;
          return (
            <li key={text} className="flex items-start gap-2">
              <span aria-hidden="true" className={met && !pending ? 'text-accent' : 'text-muted'}>
                {pending ? '○' : met ? '✓' : '✗'}
              </span>
              <span>
                <span className="sr-only">{pending ? '' : met ? 'Met: ' : 'Not met: '}</span>
                {text}
              </span>
            </li>
          );
        })}
      </ul>
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="font-medium text-text [&:not(:empty)]:mt-2"
      >
        {password && `Password strength: ${result.label}`}
        {result.common && ' · Try a less common password.'}
      </p>
    </div>
  );
}

type FieldProps = ComponentProps<'input'> & {
  label: string;
  error?: string;
  hint?: ReactNode;
  warning?: string;
  trailing?: ReactNode;
};

function Field({ label, error, hint, warning, trailing, ...input }: FieldProps) {
  const id = useId();
  const describedBy =
    [error ? `${id}-error` : '', hint ? `${id}-note` : '', warning ? `${id}-warning` : '']
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-[13px] font-medium text-muted">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`h-14 w-full rounded-card border-0 bg-field px-4 text-text placeholder:text-muted ${trailing ? 'pr-14' : ''}`}
          {...input}
        />
        {trailing && <div className="absolute inset-y-0 right-2 flex items-center">{trailing}</div>}
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-2 text-xs text-danger">
          {error}
        </p>
      )}
      {hint && (
        <div id={`${id}-note`} className="mt-2 text-xs text-muted">
          {hint}
        </div>
      )}
      {warning && (
        <p id={`${id}-warning`} aria-live="polite" className="mt-2 text-xs text-muted">
          {warning}
        </p>
      )}
    </div>
  );
}
