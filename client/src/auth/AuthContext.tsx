import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { request, setAccessToken, setUnauthorizedHandler } from '../api/client.ts';

export type User = { id: string; name: string; email: string };
type AuthValue = {
  user: User | null;
  loading: boolean;
  hasPassword: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateName: (name: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
};
type AuthResult = { user: User; accessToken: string };
const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasPassword, setHasPassword] = useState(false);

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    request<{ accessToken: string }>('/auth/refresh', { method: 'POST' }, false)
      .then(({ accessToken }) => {
        setAccessToken(accessToken);
        return request<{ user: User; hasPassword: boolean }>('/auth/me');
      })
      .then((me) => {
        setUser(me.user);
        setHasPassword(me.hasPassword);
      })
      .catch(() => {
        setAccessToken(null);
      })
      .finally(() => setLoading(false));
    return () => setUnauthorizedHandler(() => undefined);
  }, []);

  async function authenticate(path: '/auth/login' | '/auth/register', body: object): Promise<void> {
    const result = await request<AuthResult>(path, { method: 'POST', body: JSON.stringify(body) });
    setAccessToken(result.accessToken);
    setUser(result.user);
    setHasPassword(true);
  }

  const value = useMemo<AuthValue>(
    () => ({
      user,
      loading,
      hasPassword,
      login: (email, password) => authenticate('/auth/login', { email, password }),
      register: (name, email, password) => authenticate('/auth/register', { name, email, password }),
      logout: async () => {
        try {
          await request('/auth/logout', { method: 'POST' });
        } finally {
          setAccessToken(null);
          setUser(null);
        }
      },
      updateName: async (name) => {
        const result = await request<{ user: User }>('/auth/me', {
          method: 'PATCH',
          body: JSON.stringify({ name }),
        });
        setUser(result.user);
      },
      changePassword: async (currentPassword, newPassword) => {
        await request('/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        setAccessToken(null);
        setUser(null);
      },
    }),
    [user, loading, hasPassword],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
