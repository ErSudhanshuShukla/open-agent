import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

type Theme = 'light' | 'dark';

type ThemePreference = {
  theme: Theme;
  followsSystem: boolean;
  shouldPersist: boolean;
};

type ThemeContextValue = { theme: Theme; toggleTheme: () => void };

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>(() => {
    const saved = window.localStorage.getItem('theme');

    if (saved === 'light' || saved === 'dark') {
      return { theme: saved, followsSystem: false, shouldPersist: false };
    }

    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';

    return { theme: systemTheme, followsSystem: true, shouldPersist: false };
  });

  useEffect(() => {
    document.documentElement.dataset.theme = preference.theme;

    if (preference.shouldPersist) {
      window.localStorage.setItem('theme', preference.theme);
    }
  }, [preference.theme, preference.shouldPersist]);

  useEffect(() => {
    if (!preference.followsSystem) return;

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const handleChange = (event: MediaQueryListEvent) => {
      setPreference((current) =>
        current.followsSystem
          ? { ...current, theme: event.matches ? 'dark' : 'light' }
          : current,
      );
    };

    mediaQuery.addEventListener?.('change', handleChange);

    return () => {
      mediaQuery.removeEventListener?.('change', handleChange);
    };
  }, [preference.followsSystem]);

  const value = useMemo(
    () => ({
      theme: preference.theme,
      toggleTheme: () =>
        setPreference((current) => ({
          theme: current.theme === 'dark' ? 'light' : 'dark',
          followsSystem: false,
          shouldPersist: true,
        })),
    }),
    [preference.theme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
}