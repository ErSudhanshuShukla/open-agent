export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse bg-hover motion-reduce:animate-none ${className}`}
    />
  );
}