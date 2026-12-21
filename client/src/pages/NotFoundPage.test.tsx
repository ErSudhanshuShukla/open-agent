import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import App from '../App';

vi.mock('../auth/AuthContext.tsx', () => ({
  useAuth: () => ({
    user: null,
    loading: true,
  }),
}));

describe('NotFoundPage', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('should render not found page for unknown path', () => {
    window.history.pushState({}, '', '/nope');

    render(<App />);

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();

    expect(screen.getByText(/doesn't exist/i)).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Back to chats' })).toHaveAttribute('href', '/chats');
  });

  it('should redirect root path to /chats', async () => {
    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/chats');
    });
  });
});
