import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 text-center text-text">
      <h1 className="font-display text-3xl font-semibold">Page not found</h1>

      <p className="mt-3 text-muted">
        Sorry, the page you are looking for doesn't exist or may have been moved.
      </p>

      <Link
        to="/chats"
        className="mt-6 flex h-13 items-center justify-center rounded-full bg-accent px-6 font-medium text-accent-text transition-colors hover:bg-accent-hover"
      >
        Back to chats
      </Link>
    </main>
  );
}
