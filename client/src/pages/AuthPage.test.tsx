import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthPage } from './AuthPage.tsx';
import { ThemeProvider } from '../theme/ThemeProvider.tsx';

vi.mock('../auth/AuthContext.tsx', () => ({
  useAuth: () => ({ login: vi.fn(), register: vi.fn() }),
}));

function renderAuth(mode: 'login' | 'register', query = '') {
  return render(
    <MemoryRouter initialEntries={[`/${mode}${query}`]}>
      <ThemeProvider>
        <AuthPage mode={mode} />
      </ThemeProvider>
    </MemoryRouter>,
  );
}

describe('Google sign-in', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['login', 'register'] as const)('starts the same server OAuth flow from %s', (mode) => {
    renderAuth(mode);
    expect(screen.getByRole('link', { name: 'Continue with Google' })).toHaveAttribute(
      'href',
      '/api/auth/google',
    );
  });

  it('explains an account conflict and leaves password sign-in available', () => {
    renderAuth('login', '?google=conflict');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This email is already linked to a different Google account.',
    );
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });
});

it('lets people reveal and hide their password', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const user = userEvent.setup();
  renderAuth('login');
  const password = screen.getByLabelText('Password');
  expect(password).toHaveAttribute('type', 'password');

  await user.click(screen.getByRole('button', { name: 'Show password' }));
  expect(password).toHaveAttribute('type', 'text');

  await user.click(screen.getByRole('button', { name: 'Hide password' }));
  expect(password).toHaveAttribute('type', 'password');
  vi.unstubAllGlobals();
});

describe('Caps Lock warning', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows and hides the warning when Caps Lock turns on and off', () => {
    renderAuth('register');
    const password = screen.getByLabelText('Password');

    expect(screen.queryByText('Caps Lock is on')).not.toBeInTheDocument();

    fireEvent.keyDown(password, { key: 'A', modifierCapsLock: true });
    const warning = screen.getByText('Caps Lock is on');
    expect(warning).toHaveAttribute('aria-live', 'polite');

    const hint = screen.getByText('At least 8 characters');
    expect(password).toHaveAttribute('aria-describedby', `${hint.id} ${warning.id}`);

    fireEvent.keyUp(password, { key: 'a', modifierCapsLock: false });
    expect(screen.queryByText('Caps Lock is on')).not.toBeInTheDocument();
  });

  it('hides the warning when the password field loses focus', () => {
    renderAuth('login');
    const password = screen.getByLabelText('Password');

    fireEvent.keyDown(password, { key: 'A', modifierCapsLock: true });
    expect(screen.getByText('Caps Lock is on')).toBeInTheDocument();

    fireEvent.blur(password);
    expect(screen.queryByText('Caps Lock is on')).not.toBeInTheDocument();
  });
});
