import type { FastifyPluginAsync } from 'fastify';

import {
  type JwtPayload,
  optionalAuth,
  requireAuth,
} from '../../../middleware/auth';
import { LIMITS } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import { issueMessage } from '../../../utils/fields';
import { issueInvoice } from '../../admin/orders/issueInvoice';
import {
  cancelOrderBodySchema,
  myOrdersQuerySchema,
  orderIdParamSchema,
  placeOrderBodySchema,
  returnRequestBodySchema,
  trackOrderParamSchema,
} from './dto';

const storefrontOrdersController: FastifyPluginAsync = async (fastify) => {
  fastify.post(
    '/',
    {
      config: LIMITS.placeOrder,
      preHandler: [optionalAuth],
      schema: {
        tags: ['Storefront Orders'],
        summary: 'Place an order (auto-splits multi-store carts by checkoutId)',
      },
    },
    async (request, reply) => {
      const body = placeOrderBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(issueMessage(body.error, 'Please check your name, email and address'), body.error.flatten());
      }

      const user = request.user as JwtPayload | undefined;
      const rawGuestId = request.headers['x-cart-id'];
      const guestCartId =
        typeof rawGuestId === 'string' && rawGuestId.trim().length > 0
          ? rawGuestId.trim()
          : null;

      const result = await fastify.di.orderService.placeOrder(
        user?.sub ?? null,
        body.data,
        guestCartId,
      );

      return reply.status(201).send({
        status: 'success',
        data: result,
      });
    },
  );

  fastify.get(
    '/my',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Storefront Orders'],
        security: [{ bearerAuth: [] }],
        summary: 'Get logged-in customer orders (optional ?store= filter)',
      },
    },
    async (request, reply) => {
      const query = myOrdersQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const user = request.user as JwtPayload;
      const orders = await fastify.di.returnService.withReturns(
        await fastify.di.orderService.getMyOrders(user.sub, query.data.store),
      );

      return reply.status(200).send({
        status: 'success',
        data: orders,
      });
    },
  );

  fastify.get(
    '/track/:orderNumber',
    {
      config: LIMITS.orderAction,
      schema: {
        tags: ['Storefront Orders'],
        summary: 'Publicly track an order by orderNumber',
      },
    },
    async (request, reply) => {
      const params = trackOrderParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid order number', params.error.flatten());
      }

      const tracking = await fastify.di.orderService.trackByOrderNumber(
        params.data.orderNumber,
      );
      return reply.status(200).send({ status: 'success', data: tracking });
    },
  );

  fastify.patch(
    '/:id/cancel',
    {
      config: LIMITS.orderAction,
      preHandler: [requireAuth],
      schema: {
        tags: ['Storefront Orders'],
        security: [{ bearerAuth: [] }],
        summary: 'Cancel an order and restore inventory',
      },
    },
    async (request, reply) => {
      const params = orderIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid order ID', params.error.flatten());
      }
      const body = cancelOrderBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid cancel payload', body.error.flatten());
      }

      const user = request.user as JwtPayload;
      const cancelled = await fastify.di.orderService.cancelMyOrder(
        user.sub,
        params.data.id,
        body.data?.reason,
      );
      return reply.status(200).send({ status: 'success', data: cancelled });
    },
  );

  fastify.get(
    '/:id/invoice',
    {
      config: LIMITS.orderAction,
      preHandler: [requireAuth],
      schema: {
        tags: ['Storefront Orders'],
        security: [{ bearerAuth: [] }],
        summary: "Tax invoice PDF for one of the customer's own orders",
      },
    },
    async (request, reply) => {
      const params = orderIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid order ID', params.error.flatten());
      }
      // Throws unless the order is theirs.
      await fastify.di.orderService.getMyOrderById((request.user as JwtPayload).sub, params.data.id);
      return issueInvoice(fastify, params.data.id, reply);
    },
  );

  fastify.post(
    '/:id/return',
    {
      config: LIMITS.orderAction,
      preHandler: [requireAuth],
      schema: {
        tags: ['Storefront Orders'],
        security: [{ bearerAuth: [] }],
        summary: 'Ask to return a delivered order',
      },
    },
    async (request, reply) => {
      const params = orderIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid order ID', params.error.flatten());
      }
      const body = returnRequestBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(
          issueMessage(body.error, 'Tell us why you want to return this order'),
          body.error.flatten(),
        );
      }
      const created = await fastify.di.returnService.request(
        (request.user as JwtPayload).sub,
        params.data.id,
        body.data,
      );
      return reply.status(201).send({ status: 'success', data: created });
    },
  );

  fastify.get(
    '/:id',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Storefront Orders'],
        security: [{ bearerAuth: [] }],
        summary: 'Get a single order belonging to the logged-in customer',
      },
    },
    async (request, reply) => {
      const params = orderIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid order ID', params.error.flatten());
      }

      const user = request.user as JwtPayload;
      const order = await fastify.di.orderService.getMyOrderById(
        user.sub,
        params.data.id,
      );

      return reply.status(200).send({
        status: 'success',
        data: order,
      });
    },
  );
};

export default storefrontOrdersController;
