import type { FastifyInstance } from 'fastify';

/** Public catalogue reads: the same answer for every visitor. */
const CACHED =
  /^\/api\/(products|categories|home|marketing|settings|reviews)(\/|\?|$)/;

/** Writes that never change what those reads return. */
const HARMLESS_WRITES =
  /^\/api\/(cart|wishlist|auth|admin\/auth|account|analytics|contact|shipping|coupons|affiliate|products\/check-stock)(\/|\?|$)/;

const MAX_ENTRIES = 500;
const MAX_URL_LENGTH = 300;

interface Entry {
  payload: string;
  contentType: string;
  expiresAt: number;
}

/**
 * Keeps public catalogue responses in memory for `seconds`, so repeat visits
 * need no database round trips. Any other successful write (admin edits,
 * orders, payments, reviews) empties the cache before its response is sent.
 * Changes made elsewhere (scheduled jobs, another instance) show once the
 * entry expires.
 */
export function registerPublicCache(
  fastify: FastifyInstance,
  seconds: number,
): void {
  if (!(seconds > 0)) return;

  const cache = new Map<string, Entry>();
  // Raised by every write, so a read that began before it is not stored.
  let generation = 0;
  const startedAt = new WeakMap<object, number>();

  const cacheable = (method: string, url: string, auth?: string) =>
    method === 'GET' &&
    !auth &&
    url.length <= MAX_URL_LENGTH &&
    CACHED.test(url);

  fastify.addHook('onRequest', async (request, reply) => {
    if (!cacheable(request.method, request.url, request.headers.authorization)) {
      return;
    }
    const hit = cache.get(request.url);
    if (hit && hit.expiresAt > Date.now()) {
      return reply
        .header('content-type', hit.contentType)
        .header('x-cache', 'HIT')
        .send(hit.payload);
    }
    startedAt.set(request, generation);
  });

  fastify.addHook('onSend', async (request, reply, payload) => {
    if (request.method !== 'GET' && request.method !== 'OPTIONS' && request.method !== 'HEAD') {
      if (reply.statusCode < 400 && !HARMLESS_WRITES.test(request.url)) {
        generation += 1;
        cache.clear();
      }
      return payload;
    }

    if (
      startedAt.get(request) === generation &&
      reply.statusCode === 200 &&
      typeof payload === 'string'
    ) {
      if (cache.size >= MAX_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.delete(request.url);
      cache.set(request.url, {
        payload,
        contentType: String(reply.getHeader('content-type') ?? 'application/json; charset=utf-8'),
        expiresAt: Date.now() + seconds * 1000,
      });
    }
    return payload;
  });
}
