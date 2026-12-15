import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin, requirePermission } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import { lowStockQuerySchema } from '../products/dto';
import { inventoryMovementsQuerySchema } from './dto';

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

  fastify.get(
    '/movements',
    {
      schema: {
        tags: ['Admin Inventory'],
        security: [{ bearerAuth: [] }],
        summary:
          'Stock ledger: every change to shared stock (orders, cancellations, admin adjustments), newest first',
      },
    },
    async (request, reply) => {
      const parsed = inventoryMovementsQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new BadRequestError(
          'Invalid query parameters',
          parsed.error.flatten(),
        );
      }

      const result = await fastify.di.inventoryService.listMovements(
        parsed.data,
      );
      return reply.status(200).send({
        status: 'success',
        data: result.items,
        meta: result.meta,
      });
    },
  );
};

export default adminInventoryController;
