import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { BadRequestError } from '../../../utils/errors';
import { shippingQuoteBodySchema } from '../orders/dto';

const pincodeQuery = z.object({ pincode: z.string().trim().min(1).max(10) });

/** Checkout pincode check: deliverable, COD available, estimated days. */
export const storefrontShippingController: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/serviceability',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: { tags: ['Shipping'], summary: 'Can we deliver to this pincode, and is COD available?' },
    },
    async (request) => {
      const q = pincodeQuery.safeParse(request.query);
      if (!q.success) throw new BadRequestError('Enter a pincode');
      return { status: 'success', data: await fastify.di.shippingService.checkPincode(q.data.pincode) };
    },
  );

  fastify.post(
    '/quote',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: { tags: ['Shipping'], summary: 'Exact delivery charge for this cart and pincode, as checkout will charge it' },
    },
    async (request) => {
      const body = shippingQuoteBodySchema.safeParse(request.body);
      if (!body.success) throw new BadRequestError(body.error.issues[0]?.message ?? 'Invalid quote request');
      return { status: 'success', data: await fastify.di.orderService.quoteShipping(body.data) };
    },
  );
};

/** Parses whatever the courier sends; never fails, so a test ping always gets through. */
function lenientBody(raw: string, contentType: string | undefined): Record<string, unknown> {
  const text = raw.trim();
  if (!text) return {};
  if (contentType?.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(text));
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The token as Shiprocket sends it: `x-api-key`, or `Authorization` (with or without "Bearer"). */
function webhookToken(headers: Record<string, string | string[] | undefined>): string | undefined {
  const apiKey = headers['x-api-key'];
  if (typeof apiKey === 'string' && apiKey.trim()) return apiKey.trim();
  const auth = headers.authorization;
  if (typeof auth === 'string' && auth.trim()) return auth.trim().replace(/^Bearer\s+/i, '');
  return undefined;
}

/**
 * Shiprocket tracking webhook. Shiprocket sends the token configured in its
 * dashboard as `x-api-key`. The path avoids the word "shiprocket", which
 * Shiprocket refuses in webhook URLs.
 *
 * Shiprocket's "Test Webhook" may send an empty or non-JSON body, or probe
 * the URL with GET, so this plugin accepts any body and answers GET too.
 */
export const logisticsWebhookController: FastifyPluginAsync = async (fastify) => {
  fastify.removeAllContentTypeParsers();
  fastify.addContentTypeParser('*', { parseAs: 'string', bodyLimit: 1024 * 1024 }, (request, body, done) => {
    done(null, lenientBody(String(body), request.headers['content-type']));
  });

  fastify.get(
    '/tracking-hook',
    { schema: { tags: ['Shipping'], summary: 'Reachability check for the tracking webhook' } },
    async () => ({ status: 'success', data: { ok: true } }),
  );

  fastify.post(
    '/tracking-hook',
    { schema: { tags: ['Shipping'], summary: 'Courier tracking updates (Shiprocket webhook)' } },
    async (request, reply) => {
      const svc = fastify.di.shippingService;
      if (!svc.verifyWebhookToken(webhookToken(request.headers))) {
        return reply.status(401).send({ status: 'error', message: 'Invalid token' });
      }
      const body = (request.body ?? {}) as Record<string, unknown>;
      try {
        const result = await svc.handleWebhook(body);
        return reply.status(200).send({ status: 'success', data: result });
      } catch (err) {
        // Answer 200 so Shiprocket doesn't disable the hook; the poll job catches up.
        request.log.error({ err, awb: body.awb }, 'tracking webhook failed');
        return reply.status(200).send({ status: 'success', data: { handled: false } });
      }
    },
  );
};
