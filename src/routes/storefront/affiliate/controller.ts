import type { FastifyPluginAsync } from 'fastify';

import { clientIp } from '../../../middleware/rateLimits';
import { trackClickBodySchema } from '../../admin/affiliate/dto';

/**
 * Referral link tracking. The storefront calls this when a shopper lands with
 * ?ref=CODE and keeps the returned clickId for checkout. Unknown or inactive
 * codes get 204 and nothing is recorded.
 */
const storefrontAffiliateController: FastifyPluginAsync = async (fastify) => {
  fastify.post(
    '/click',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: { tags: ['Affiliate'], summary: 'Record a referral visit' },
    },
    async (request, reply) => {
      const body = trackClickBodySchema.safeParse(request.body);
      if (!body.success) return reply.status(204).send();

      const result = await fastify.di.affiliateService.trackClick({
        ...body.data,
        ip: clientIp(request),
        userAgent: request.headers['user-agent'] ?? null,
      });
      if (!result) return reply.status(204).send();
      return reply.status(200).send({ status: 'success', data: result });
    },
  );
};

export default storefrontAffiliateController;
