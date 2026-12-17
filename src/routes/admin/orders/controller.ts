import type { FastifyPluginAsync } from 'fastify';

import {
  requireAccess,
  requireAdmin,
  requirePermission,
  storeScopeGuard,
} from '../../../middleware/auth';
import { orderStores } from '../../../middleware/storeScopeLoaders';
import { BadRequestError, ConflictError, NotFoundError } from '../../../utils/errors';
import { runTransaction } from '../../../utils/transaction';
import {
  adminOrderIdParamSchema,
  adminOrderListQuerySchema,
  createRefundBodySchema,
  exportOrdersQuerySchema,
  processRefundBodySchema,
  refundParamSchema,
  rejectRefundBodySchema,
  updateOrderStatusBodySchema,
} from './dto';
import { invoiceBlocker, renderInvoicePdf } from './invoice';
import { registerShippingRoutes } from './shippingRoutes';

const adminOrdersController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'orders.read', write: 'orders.update' }));
  fastify.addHook('preHandler', storeScopeGuard({ loadRecordStores: orderStores(fastify) }));

  const requireRefund = requirePermission('orders.refund');

  registerShippingRoutes(fastify);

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
        summary:
          'Export orders as CSV. Filters: store, orderStatus, paymentStatus, from/to (YYYY-MM-DD, inclusive, UTC)',
      },
    },
    async (request, reply) => {
      const query = exportOrdersQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const csv = await fastify.di.analyticsService.exportOrdersCsv(query.data);
      const name = [
        'orders',
        query.data.store ?? 'all-stores',
        query.data.from,
        query.data.to,
      ]
        .filter(Boolean)
        .join('_');
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${name}.csv"`)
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
        summary:
          'Full admin order detail: customer, status timeline, refunds, payments and refundable amount',
      },
    },
    async (request, reply) => {
      const params = adminOrderIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid order ID', params.error.flatten());
      }

      const [order, affiliate] = await Promise.all([
        fastify.di.orderService.getAdminOrderDetail(params.data.id),
        fastify.di.affiliateService.orderAffiliate(params.data.id),
      ]);
      return reply
        .status(200)
        .send({ status: 'success', data: { ...order, affiliate } });
    },
  );

  fastify.get(
    '/:id/invoice',
    {
      schema: {
        tags: ['Admin Orders'],
        security: [{ bearerAuth: [] }],
        summary:
          'Tax invoice PDF. The first download gives the order its invoice number (per-storefront sequence).',
      },
    },
    async (request, reply) => {
      const params = adminOrderIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid order ID', params.error.flatten());
      }

      const existing = await fastify.di.orderRepo.findById(params.data.id);
      if (!existing) throw new NotFoundError('Order not found');
      const blocker = invoiceBlocker(existing);
      if (blocker) throw new ConflictError(blocker);

      const order = await runTransaction((tx) =>
        fastify.di.orderRepo.issueInvoiceNumber(params.data.id, tx),
      );
      if (!order) throw new NotFoundError('Order not found');

      const [settings, refunds] = await Promise.all([
        fastify.di.storeSettingsRepo.findByStore(order.store),
        fastify.di.refundRepo.findByOrder(order.id),
      ]);
      const pdf = await renderInvoicePdf(order, settings, refunds);
      return reply
        .header('Content-Type', 'application/pdf')
        .header(
          'Content-Disposition',
          `attachment; filename="${order.invoiceNumber ?? order.orderNumber}.pdf"`,
        )
        .status(200)
        .send(pdf);
    },
  );

  fastify.patch(
    '/:id/status',
    {
      schema: {
        tags: ['Admin Orders'],
        security: [{ bearerAuth: [] }],
        summary:
          'Update orderStatus and/or paymentStatus. CANCELLED restocks inventory and, for a paid order, queues a refund. REFUNDED/PARTIALLY_REFUNDED are set only by processing refunds.',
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

  fastify.post(
    '/:id/refunds',
    {
      preHandler: requireRefund,
      schema: {
        tags: ['Admin Orders'],
        security: [{ bearerAuth: [] }],
        summary:
          'Create a pending refund: amount (up to the refundable amount), reason, optional restockItems [{orderItemId, qty}]',
      },
    },
    async (request, reply) => {
      const params = adminOrderIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid order ID', params.error.flatten());
      }
      const body = createRefundBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid refund', body.error.flatten());
      }

      const refund = await fastify.di.refundService.createRefund(
        params.data.id,
        body.data,
        { adminUserId: request.admin?.id ?? null },
      );
      return reply.status(201).send({ status: 'success', data: refund });
    },
  );

  fastify.post(
    '/:id/refunds/:refundId/process',
    {
      preHandler: requireRefund,
      schema: {
        tags: ['Admin Orders'],
        security: [{ bearerAuth: [] }],
        summary:
          'Pay out a pending refund: through the gateway (orders paid online) or recorded as a manual refund with a reference. Restocks the listed lines.',
      },
    },
    async (request, reply) => {
      const params = refundParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid refund ID', params.error.flatten());
      }
      const body = processRefundBodySchema.safeParse(request.body ?? {});
      if (!body.success) {
        throw new BadRequestError('Invalid request', body.error.flatten());
      }

      const refund = await fastify.di.refundService.processRefund(
        params.data.id,
        params.data.refundId,
        body.data,
        { adminUserId: request.admin?.id ?? null },
      );
      return reply.status(200).send({ status: 'success', data: refund });
    },
  );

  fastify.post(
    '/:id/refunds/:refundId/reject',
    {
      preHandler: requireRefund,
      schema: {
        tags: ['Admin Orders'],
        security: [{ bearerAuth: [] }],
        summary: 'Reject a pending refund',
      },
    },
    async (request, reply) => {
      const params = refundParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid refund ID', params.error.flatten());
      }
      const body = rejectRefundBodySchema.safeParse(request.body ?? {});
      if (!body.success) {
        throw new BadRequestError('Invalid request', body.error.flatten());
      }

      const refund = await fastify.di.refundService.rejectRefund(
        params.data.id,
        params.data.refundId,
        body.data.note ?? null,
        { adminUserId: request.admin?.id ?? null },
      );
      return reply.status(200).send({ status: 'success', data: refund });
    },
  );
};

export default adminOrdersController;
