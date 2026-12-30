import { useId, useState, type ComponentProps, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';

const cardClass = 'space-y-5 rounded-panel bg-surface px-7 py-8 sm:px-10';
const buttonClass =
  'h-13 w-full rounded-full bg-accent font-medium text-accent-text transition-colors hover:bg-accent-hover disabled:opacity-60';

function errorMessage(reason: unknown): string {
  if (!(reason instanceof ApiError)) return 'Unable to connect. Please try again.';
  return reason.errors[0]?.message ?? reason.message;
}

function Field({ label, ...input }: ComponentProps<'input'> & { label: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-[13px] font-medium text-muted">
        {label}
      </label>
      <input id={id} className="h-14 w-full rounded-card border-0 bg-field px-4 text-text" {...input} />
    </div>
  );
}

export function SettingsPage() {
  const { user, hasPassword, updateName, changePassword } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [nameSaved, setNameSaved] = useState(false);
  const [nameError, setNameError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNameSaved(false);
    setNameError('');
    setSavingName(true);
    try {
      await updateName(name);
      setNameSaved(true);
    } catch (reason) {
      setNameError(errorMessage(reason));
    } finally {
      setSavingName(false);
    }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError('');
    setSavingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
    } catch (reason) {
      setPasswordError(errorMessage(reason));
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <div className="min-h-dvh bg-background px-6 pb-16">
      <header className="mx-auto flex max-w-110 items-center justify-between py-6">
        <Link to="/chats" className="font-medium text-accent hover:underline">
          Back to chats
        </Link>
        <ThemeToggle />
      </header>
      <main className="mx-auto max-w-110 space-y-6">
        <h1 className="font-display text-[32px] leading-tight">Settings</h1>

        <form onSubmit={saveName} className={cardClass}>
          <h2 className="font-display text-xl">Profile</h2>
          <Field
            label="Name"
            required
            maxLength={60}
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          {nameError && (
            <p role="alert" className="text-sm text-danger">
              {nameError}
            </p>
          )}
          {nameSaved && (
            <p role="status" className="text-sm text-muted">
              Name updated
            </p>
          )}
          <button className={buttonClass} disabled={savingName}>
            Save name
          </button>
        </form>

        {hasPassword ? (
          <form onSubmit={savePassword} className={cardClass}>
            <h2 className="font-display text-xl">Password</h2>
            <Field
              label="Current password"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
            <Field
              label="New password"
              type="password"
              required
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
            <p className="text-sm text-muted">You’ll be signed out after changing your password.</p>
            {passwordError && (
              <p role="alert" className="text-sm text-danger">
                {passwordError}
              </p>
            )}
            <button className={buttonClass} disabled={savingPassword}>
              Change password
            </button>
          </form>
        ) : (
          <p className={`${cardClass} text-muted`}>
            You sign in with Google, so there’s no password to change.
          </p>
        )}
      </main>
    </div>
  );
}
