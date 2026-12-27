import type { FastifyPluginAsync } from 'fastify';

import { LIMITS } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import { trackVisitorBodySchema } from '../../admin/analytics/dto';

const storefrontAnalyticsController: FastifyPluginAsync = async (fastify) => {
  fastify.post(
    '/track',
    {
      config: LIMITS.analytics,
      schema: {
        tags: ['Storefront Analytics'],
        summary: 'Record storefront page view / visitor event',
      },
    },
    async (request, reply) => {
      const body = trackVisitorBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid visitor event payload', body.error.flatten());
      }

      const result = await fastify.di.analyticsService.trackVisitor(body.data);
      return reply.status(201).send({ status: 'success', data: result });
    },
  );
};

export default storefrontAnalyticsController;
