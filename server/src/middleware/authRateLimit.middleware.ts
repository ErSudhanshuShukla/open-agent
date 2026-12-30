import type { RequestHandler } from 'express';
import { AppError } from '../utils/AppError.js';

const WINDOW_MS = 60_000;
const LIMIT = 10;

/** Creates an in-memory limiter that allows ten auth attempts per IP per minute. */
export function createAuthRateLimit(): RequestHandler {
  const requests = new Map<string, number[]>();
  return (req, _res, next) => {
    const now = Date.now();
    const clientIp = req.ip ?? 'unknown';
    const recent = (requests.get(clientIp) ?? []).filter((timestamp) => now - timestamp < WINDOW_MS);
    if (recent.length >= LIMIT) {
      next(new AppError(429, 'TOO_MANY_REQUESTS', 'Too many authentication attempts; try again shortly'));
      return;
    }
    recent.push(now);
    requests.set(clientIp, recent);
    next();
  };
}

/** Limits password-change attempts by account and by IP. Use after requireAuth. */
export function createPasswordChangeRateLimit(): RequestHandler {
  const attempts = new Map<string, number[]>();
  return (req, _res, next) => {
    const now = Date.now();
    const keys = [`user:${req.userId}`, `ip:${req.ip ?? 'unknown'}`];
    const entries = keys.map((key) => ({
      key,
      recent: (attempts.get(key) ?? []).filter((time) => now - time < WINDOW_MS),
    }));
    if (entries.some(({ recent }) => recent.length >= LIMIT)) {
      next(new AppError(429, 'TOO_MANY_REQUESTS', 'Too many password attempts; try again shortly'));
      return;
    }
    entries.forEach(({ key, recent }) => attempts.set(key, [...recent, now]));
    next();
  };
}
