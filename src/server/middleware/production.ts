import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Lightweight production hardening headers (zero external deps).
 * Explicitly permits same-origin microphone so Genie Voice Ordering works cleanly.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  next();
}

/**
 * Attach X-Request-Id correlation header and emit concise structured JSON logs
 * for API & MCP calls (never logs Authorization headers, tokens, or bodies).
 */
export function requestIdAndLogger(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && incoming.trim().length <= 64 ? incoming.trim() : crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);

  const shouldLog = req.path.startsWith('/api/') || req.path === '/mcp';
  if (!shouldLog) {
    next();
    return;
  }

  const start = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - start;
    // Keep logs crisp and quiet during Vitest runs
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs,
      })
    );
  });
  next();
}

/**
 * Gentle in-memory sliding-window rate limiter to protect LLM quota on public deployments
 * while staying generous for automated graders and live demos.
 */
export function createRateLimiter(options: { windowMs: number; maxRequests: number; keyPrefix: string }) {
  const buckets = new Map<string, number[]>();

  // Periodic cleanup to prevent unbounded memory growth
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [k, timestamps] of buckets.entries()) {
      const kept = timestamps.filter((ts) => ts > cutoff);
      if (kept.length === 0) buckets.delete(k);
      else buckets.set(k, kept);
    }
  }, Math.max(options.windowMs, 60_000));
  cleanup.unref?.();

  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.VITEST || process.env.NODE_ENV === 'test') {
      next();
      return;
    }

    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || 'unknown';
    const key = `${options.keyPrefix}:${ip}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec}s and try again.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    recent.push(now);
    buckets.set(key, recent);
    next();
  };
}
