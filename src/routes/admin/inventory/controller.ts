import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin, requirePermission } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import { lowStockQuerySchema } from '../products/dto';

const adminInventoryController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requirePermission('catalog'));

  fastify.get(
    '/low-stock',
    {
      schema: {
        tags: ['Admin Inventory'],
        security: [{ bearerAuth: [] }],
        summary: 'List low-stock products and variants',
      },
    },
    async (request, reply) => {
    const parsed = lowStockQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
    }

    const threshold = parsed.data.threshold ?? parsed.data.limit ?? 5;
    const items = await fastify.di.adminProductService.getLowStock(
      threshold,
      parsed.data.store,
    );

    return reply.status(200).send({
      status: 'success',
      data: items,
      meta: { threshold, count: items.length },
    });
  });
};

export default adminInventoryController;
