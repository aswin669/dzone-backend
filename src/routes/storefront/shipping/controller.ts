import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { BadRequestError } from '../../../utils/errors';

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
};

/**
 * Shiprocket tracking webhook. Shiprocket sends the token configured in its
 * dashboard as `x-api-key`. The path avoids the word "shiprocket", which
 * Shiprocket refuses in webhook URLs.
 */
export const logisticsWebhookController: FastifyPluginAsync = async (fastify) => {
  fastify.post(
    '/tracking-hook',
    { schema: { tags: ['Shipping'], summary: 'Courier tracking updates (Shiprocket webhook)' } },
    async (request, reply) => {
      const svc = fastify.di.shippingService;
      const token = request.headers['x-api-key'];
      if (!svc.verifyWebhookToken(typeof token === 'string' ? token : undefined)) {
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
