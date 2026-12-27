import type { FastifyRequest } from 'fastify';

import { TooManyRequestsError } from '../utils/errors';

const first = (value: string | string[] | undefined): string | undefined =>
  (Array.isArray(value) ? value[0] : value)?.split(',')[0].trim() || undefined;

/**
 * The visitor's address. On Render every request arrives through Cloudflare,
 * so `request.ip` is a proxy shared by many visitors. Cloudflare overwrites
 * CF-Connecting-IP, so visitors cannot fake it there; anywhere else the
 * header is not trusted.
 */
export function clientIp(request: FastifyRequest): string {
  if (!process.env.RENDER) return request.ip;
  return (
    first(request.headers['cf-connecting-ip']) ??
    first(request.headers['x-forwarded-for']) ??
    request.ip
  );
}

/** One IPv6 customer owns a whole /64, so those addresses count as one. */
export function rateLimitKey(request: FastifyRequest): string {
  const ip = clientIp(request).toLowerCase();
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

export function rateLimitError(
  _request: FastifyRequest,
  context: { after: string },
): Error {
  return new TooManyRequestsError(
    `Too many requests. Please try again in ${context.after}.`,
  );
}

const limit = (max: number, timeWindow: string) => ({
  rateLimit: { max, timeWindow },
});

/**
 * Per-visitor limits, used as a route's `config`. Many mobile customers share
 * one address, so these stop floods rather than busy shoppers. Payment and
 * courier webhooks are never limited: a refused one is a missed payment.
 */
export const LIMITS = {
  login: limit(20, '1 minute'),
  register: limit(20, '1 hour'),
  refresh: limit(120, '1 minute'),
  passwordReset: limit(10, '15 minutes'),
  contact: limit(10, '10 minutes'),
  review: limit(10, '10 minutes'),
  coupon: limit(30, '1 minute'),
  placeOrder: limit(20, '1 minute'),
  orderAction: limit(30, '1 minute'),
  payment: limit(30, '1 minute'),
  stockCheck: limit(60, '1 minute'),
  shopping: limit(120, '1 minute'),
  analytics: limit(120, '1 minute'),
} as const;

const bodyEmail = (request: FastifyRequest): string => {
  const email = (request.body as { email?: unknown } | null)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
};

/** Stops guessing one account's password, without locking its owner out elsewhere. */
export const LOGIN_PER_ACCOUNT = {
  max: 10,
  timeWindow: '15 minutes',
  keyGenerator: (request: FastifyRequest) =>
    `${rateLimitKey(request)}|${bodyEmail(request)}`,
};

/** Stops flooding one inbox with reset emails, whoever asks. */
export const RESET_EMAIL_PER_ACCOUNT = {
  max: 3,
  timeWindow: '15 minutes',
  keyGenerator: bodyEmail,
};

type Limiter = (request: FastifyRequest) => Promise<
  | { isAllowed: true }
  | { isAllowed: false; isExceeded: boolean; ttlInSeconds: number }
>;

/** Applies a second limit inside a handler, once the body has been read. */
export async function enforceLimit(
  limiter: Limiter,
  request: FastifyRequest,
): Promise<void> {
  const result = await limiter(request);
  if (result.isAllowed || !result.isExceeded) return;
  const minutes = Math.max(1, Math.ceil(result.ttlInSeconds / 60));
  throw rateLimitError(request, {
    after: `${minutes} minute${minutes === 1 ? '' : 's'}`,
  });
}
