import type { FastifyPluginAsync } from 'fastify';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { orderStores } from '../../../middleware/storeScopeLoaders';
import { BadRequestError } from '../../../utils/errors';
import { exportOrdersQuerySchema } from '../analytics/dto';
import {
  adminOrderIdParamSchema,
  adminOrderListQuerySchema,
  updateOrderStatusBodySchema,
} from './dto';

const adminOrdersController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'orders.read', write: 'orders.update' }));
  fastify.addHook('preHandler', storeScopeGuard({ loadRecordStores: orderStores(fastify) }));

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Orders'],
        security: [{ bearerAuth: [] }],
        summary: 'List all orders with store/status filters',
      },
    },
    async (request, reply) => {
      const query = adminOrderListQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const result = await fastify.di.orderService.listAdminOrders(query.data);
      return reply.status(200).send({
        status: 'success',
        data: result.items,
        meta: result.meta,
      });
    },
  );

  fastify.get(
    '/export',
    {
      schema: {
        tags: ['Admin Orders'],
        security: [{ bearerAuth: [] }],
        summary: 'Export orders as CSV',
      },
    },
    async (request, reply) => {
      const query = exportOrdersQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const csv = await fastify.di.analyticsService.exportOrdersCsv(
        query.data.store,
        query.data.orderStatus,
      );
      return reply
        .header('Content-Type', 'text/csv')
        .header(
          'Content-Disposition',
          `attachment; filename="dzone-orders-${Date.now()}.csv"`,
        )
        .status(200)
        .send(csv);
    },
  );

  fastify.get(
    '/:id',
    {
      schema: {
        tags: ['Admin Orders'],
        security: [{ bearerAuth: [] }],
        summary: 'Get full admin order detail with customer summary',
      },
    },
    async (request, reply) => {
      const params = adminOrderIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid order ID', params.error.flatten());
      }

      const order = await fastify.di.orderService.getAdminOrderDetail(
        params.data.id,
      );
      return reply.status(200).send({ status: 'success', data: order });
    },
  );

  fastify.patch(
    '/:id/status',
    {
      schema: {
        tags: ['Admin Orders'],
        security: [{ bearerAuth: [] }],
        summary:
          'Update orderStatus and/or paymentStatus. CANCELLED restocks inventory (optional cancelReason); cancelled orders cannot be reopened.',
      },
    },
    async (request, reply) => {
      const params = adminOrderIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid order ID', params.error.flatten());
      }

      const body = updateOrderStatusBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid status payload', body.error.flatten());
      }

      const updated = await fastify.di.orderService.updateOrderStatus(
        params.data.id,
        body.data,
        { adminUserId: request.admin?.id ?? null },
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );
};

export default adminOrdersController;
