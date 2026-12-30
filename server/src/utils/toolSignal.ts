/** Combines an optional caller AbortSignal with a timeout signal. */
export function combineAbortSignal(signal?: AbortSignal, timeoutMs = 10_000): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
}

/** Returns true when an error was caused by the caller's AbortSignal rather than a timeout. */
export function isCallerAbort(error: unknown, callerSignal?: AbortSignal): boolean {
  if (!callerSignal?.aborted) return false;
  if (error === callerSignal.reason) return true;
  return error instanceof Error && error.name === 'AbortError';
}
