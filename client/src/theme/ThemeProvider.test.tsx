import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { ThemeProvider } from './ThemeProvider.tsx';

function createSystemTheme(dark: boolean) {
  let listener: ((event: MediaQueryListEvent) => void) | undefined;
  let currentDark = dark;

  const mediaQuery = {
    matches: dark,
    addEventListener: vi.fn((_event: string, callback: (event: MediaQueryListEvent) => void) => {
      listener = callback;
    }),
    removeEventListener: vi.fn((_event: string, callback: (event: MediaQueryListEvent) => void) => {
      if (listener === callback) listener = undefined;
    }),
  } as unknown as MediaQueryList;

  vi.stubGlobal('matchMedia', vi.fn(() => mediaQuery));

  return {
    mediaQuery,
    changeTheme(nextDark: boolean) {
      currentDark = nextDark;
      listener?.({ matches: currentDark } as MediaQueryListEvent);
    },
  };
}

describe('theme preference', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults to the system preference', () => {
    createSystemTheme(true);

    render(<ThemeProvider><ThemeToggle /></ThemeProvider>);

    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('does not save the system preference on initial render', () => {
    createSystemTheme(true);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    render(<ThemeProvider><ThemeToggle /></ThemeProvider>);

    expect(setItem).not.toHaveBeenCalledWith('theme', expect.anything());
  });

  it('updates the theme when the system preference changes', () => {
    const system = createSystemTheme(false);

    render(<ThemeProvider><ThemeToggle /></ThemeProvider>);

    expect(document.documentElement.dataset.theme).toBe('light');

    act(() => {
      system.changeTheme(true);
    });

    expect(document.documentElement.dataset.theme).toBe('dark');

    act(() => {
      system.changeTheme(false);
    });

    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('stops following the system after a manual theme selection', () => {
    const system = createSystemTheme(false);

    render(<ThemeProvider><ThemeToggle /></ThemeProvider>);

    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('theme')).toBe('dark');
    expect(system.mediaQuery.removeEventListener).toHaveBeenCalled();

    system.changeTheme(false);

    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('removes the system theme listener on unmount', () => {
    const system = createSystemTheme(false);

    const { unmount } = render(<ThemeProvider><ThemeToggle /></ThemeProvider>);

    unmount();

    expect(system.mediaQuery.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it('saves the toggled preference', () => {
    createSystemTheme(false);

    render(<ThemeProvider><ThemeToggle /></ThemeProvider>);

    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('theme')).toBe('dark');
  });

  it('prefers a saved choice over the system preference', () => {
    window.localStorage.setItem('theme', 'light');
    const system = createSystemTheme(true);

    render(<ThemeProvider><ThemeToggle /></ThemeProvider>);

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(system.mediaQuery.addEventListener).not.toHaveBeenCalled();
  });
});
