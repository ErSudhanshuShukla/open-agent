import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.tsx';
import { ChatPage } from './pages/ChatPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { RegisterPage } from './pages/RegisterPage.tsx';
import NotFoundPage from './pages/NotFoundPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

function ProtectedChat() {
  const { user, loading } = useAuth();
  if (loading) return <main className="grid min-h-screen place-items-center text-muted">Loading…</main>;
  return user ? <ChatPage /> : <Navigate to="/login" replace />;
}

function ProtectedSettings() {
  const { user, loading } = useAuth();
  if (loading) return <main className="grid min-h-screen place-items-center text-muted">Loading…</main>;
  return user ? <SettingsPage /> : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/chats" element={<ProtectedChat />} />
        <Route path="/chats/:chatId" element={<ProtectedChat />} />
        <Route path="/settings" element={<ProtectedSettings />} />
        <Route path="/" element={<Navigate to="/chats" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}
