import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client.ts';
import { ThemeProvider } from '../theme/ThemeProvider.tsx';
import { SettingsPage } from './SettingsPage.tsx';

const auth = vi.hoisted(() => ({
  hasPassword: true,
  updateName: vi.fn(),
  changePassword: vi.fn(),
}));

vi.mock('../auth/AuthContext.tsx', () => ({
  useAuth: () => ({ user: { id: '1', name: 'Student', email: 'student@example.com' }, ...auth }),
}));

function renderSettings() {
  return render(
    <MemoryRouter>
      <ThemeProvider>
        <SettingsPage />
      </ThemeProvider>
    </MemoryRouter>,
  );
}

describe('SettingsPage', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    auth.hasPassword = true;
    auth.updateName.mockReset().mockResolvedValue(undefined);
    auth.changePassword.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves a new name', async () => {
    const user = userEvent.setup();
    renderSettings();
    const name = screen.getByLabelText('Name');

    await user.clear(name);
    await user.type(name, 'New Name');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(auth.updateName).toHaveBeenCalledWith('New Name');
    expect(await screen.findByRole('status')).toHaveTextContent('Name updated');
  });

  it('submits the current and new password', async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.type(screen.getByLabelText('Current password'), 'valid-pass-123');
    await user.type(screen.getByLabelText('New password'), 'new-pass-456');
    await user.click(screen.getByRole('button', { name: 'Change password' }));

    expect(auth.changePassword).toHaveBeenCalledWith('valid-pass-123', 'new-pass-456');
  });

  it('shows the server error for a wrong current password', async () => {
    auth.changePassword.mockRejectedValue(
      Object.assign(Object.create(ApiError.prototype), {
        message: 'Current password is incorrect',
        errors: [],
      }),
    );
    const user = userEvent.setup();
    renderSettings();

    await user.type(screen.getByLabelText('Current password'), 'wrong-pass-123');
    await user.type(screen.getByLabelText('New password'), 'new-pass-456');
    await user.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Current password is incorrect');
  });

  it('shows a message instead of the password form for Google-only accounts', () => {
    auth.hasPassword = false;
    renderSettings();

    expect(screen.getByText(/sign in with Google/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
  });
});
