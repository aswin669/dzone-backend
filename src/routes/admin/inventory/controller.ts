import type { FastifyPluginAsync } from 'fastify';

import {
  adminStoreScope,
  requireAccess,
  requireAdmin,
  storeScopeGuard,
} from '../../../middleware/auth';
import { productStores } from '../../../middleware/storeScopeLoaders';
import { BadRequestError, ForbiddenError } from '../../../utils/errors';
import { lowStockQuerySchema } from '../products/dto';
import {
  adjustStockBodySchema,
  inventoryMovementsQuerySchema,
  productIdParamSchema,
  reconcileQuerySchema,
  stockListQuerySchema,
} from './dto';

const adminInventoryController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'inventory.read', write: 'inventory.adjust' }));
  // `/reconcile/:id` is a product id: a scoped admin may only change stock
  // shared with storefronts they manage.
  fastify.addHook(
    'preHandler',
    storeScopeGuard({ loadRecordStores: productStores(fastify) }),
  );

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Inventory'],
        security: [{ bearerAuth: [] }],
        summary:
          'Shared stock per product (one figure for every storefront it is on), with variants. level=all|low|out',
      },
    },
    async (request, reply) => {
      const parsed = stockListQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
      }
      const result = await fastify.di.inventoryService.listStock(parsed.data);
      return reply.status(200).send({
        status: 'success',
        data: result.items,
        meta: { ...result.meta, threshold: parsed.data.threshold },
      });
    },
  );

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
          'Stock ledger: every change to shared stock (orders, cancellations, refunds, admin adjustments), newest first',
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

  fastify.post(
    '/adjust',
    {
      schema: {
        tags: ['Admin Inventory'],
        security: [{ bearerAuth: [] }],
        summary:
          'Add (delta > 0) or remove (delta < 0) units of a product or variant, with a required note. Never goes below zero.',
      },
    },
    async (request, reply) => {
      const body = adjustStockBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid adjustment', body.error.flatten());
      }

      // Stock is shared: changing it changes every storefront the product is
      // on, so a scoped admin needs all of them.
      const scope = adminStoreScope(request);
      if (scope) {
        const product = await fastify.di.productRepo.findById(body.data.productId);
        if (product && product.stores.some((s) => !scope.includes(s))) {
          throw new ForbiddenError(
            'This product is also sold on storefronts outside your access',
          );
        }
      }

      const result = await fastify.di.inventoryService.adjust(
        {
          productId: body.data.productId,
          variantId: body.data.variantId ?? null,
          delta: body.data.delta,
          note: body.data.note,
        },
        { adminUserId: request.admin?.id ?? null },
      );
      return reply.status(200).send({ status: 'success', data: result });
    },
  );

  fastify.get(
    '/reconcile',
    {
      schema: {
        tags: ['Admin Inventory'],
        security: [{ bearerAuth: [] }],
        summary:
          'Products whose stock is not the sum of their variant stock (should always be empty)',
      },
    },
    async (request, reply) => {
      const parsed = reconcileQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
      }
      const items = await fastify.di.inventoryService.findStockMismatches(
        parsed.data.store,
      );
      return reply.status(200).send({
        status: 'success',
        data: items,
        meta: { count: items.length },
      });
    },
  );

  fastify.post(
    '/reconcile/:id',
    {
      schema: {
        tags: ['Admin Inventory'],
        security: [{ bearerAuth: [] }],
        summary: "Reset a product's stock to the sum of its variants (writes a ledger row)",
      },
    },
    async (request, reply) => {
      const params = productIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid product ID', params.error.flatten());
      }
      const result = await fastify.di.inventoryService.reconcileProduct(
        params.data.id,
        { adminUserId: request.admin?.id ?? null },
      );
      return reply.status(200).send({ status: 'success', data: result });
    },
  );
};

export default adminInventoryController;
