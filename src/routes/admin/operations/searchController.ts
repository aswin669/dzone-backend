import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import { adminGlobalSearchQuerySchema } from './dto';

const adminSearchController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', storeScopeGuard());

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Search'],
        security: [{ bearerAuth: [] }],
        summary: 'Global admin search across products, orders, customers, and categories',
      },
    },
    async (request, reply) => {
      const query = adminGlobalSearchQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid search query', query.error.flatten());
      }

      const results = await fastify.di.auditRepo.globalSearch(
        query.data.q,
        query.data.store,
        query.data.limit,
      );
      return reply.status(200).send({ status: 'success', data: results });
    },
  );
};

export default adminSearchController;
