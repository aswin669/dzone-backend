import type { FastifyPluginAsync } from 'fastify';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { productStores } from '../../../middleware/storeScopeLoaders';
import { BadRequestError } from '../../../utils/errors';
import {
  adminProductListQuerySchema,
  bulkUpdateStorefrontsBodySchema,
  createProductBodySchema,
  productIdParamSchema,
  quickStockUpdateBodySchema,
  updateProductBodySchema,
  updateProductStatusBodySchema,
  updateStorefrontsBodySchema,
} from './dto';
import { productEntitySchema } from './schema';

const adminProductsController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'catalog.read', write: 'catalog.write' }));
  fastify.addHook('preHandler', storeScopeGuard({ loadRecordStores: productStores(fastify) }));

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Products'],
        response: {
          200: {
            type: 'object',
            properties: {
              status: { type: 'string' },
              data: { type: 'array', items: productEntitySchema },
              meta: {
                type: 'object',
                properties: {
                  page: { type: 'integer' },
                  limit: { type: 'integer' },
                  total: { type: 'integer' },
                  totalPages: { type: 'integer' },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const parsed = adminProductListQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
      }

      const result = await fastify.di.adminProductService.list(parsed.data);
      return reply.status(200).send({
        status: 'success',
        data: result.items,
        meta: result.meta,
      });
    },
  );

  fastify.get('/:id', async (request, reply) => {
    const params = productIdParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid product ID', params.error.flatten());
    }

    const item = await fastify.di.adminProductService.getById(params.data.id);
    return reply.status(200).send({ status: 'success', data: item });
  });

  fastify.post('/', async (request, reply) => {
    const body = createProductBodySchema.safeParse(request.body);
    if (!body.success) {
      throw new BadRequestError('Invalid product payload', body.error.flatten());
    }

    const created = await fastify.di.adminProductService.create(body.data, {
      adminUserId: request.admin?.id ?? null,
    });
    return reply.status(201).send({ status: 'success', data: created });
  });

  const handleUpdate = async (
    request: { params: unknown; body: unknown; admin?: { id: string } },
    reply: { status: (code: number) => { send: (payload: unknown) => unknown } },
  ) => {
    const params = productIdParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid product ID', params.error.flatten());
    }

    const body = updateProductBodySchema.safeParse(request.body);
    if (!body.success) {
      throw new BadRequestError('Invalid product payload', body.error.flatten());
    }

    const updated = await fastify.di.adminProductService.update(
      params.data.id,
      body.data,
      { adminUserId: request.admin?.id ?? null },
    );
    return reply.status(200).send({ status: 'success', data: updated });
  };

  fastify.put('/:id', handleUpdate);
  fastify.patch('/:id', handleUpdate);

  fastify.patch('/:id/status', async (request, reply) => {
    const params = productIdParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid product ID', params.error.flatten());
    }

    const body = updateProductStatusBodySchema.safeParse(request.body);
    if (!body.success) {
      throw new BadRequestError('Invalid status payload', body.error.flatten());
    }

    const updated = await fastify.di.adminProductService.updateStatus(
      params.data.id,
      body.data,
    );
    return reply.status(200).send({ status: 'success', data: updated });
  });

  fastify.patch('/:id/stock', async (request, reply) => {
    const params = productIdParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid product ID', params.error.flatten());
    }

    const body = quickStockUpdateBodySchema.safeParse(request.body);
    if (!body.success) {
      throw new BadRequestError('Invalid stock payload', body.error.flatten());
    }

    const updated = await fastify.di.adminProductService.updateStock(
      params.data.id,
      body.data,
      { adminUserId: request.admin?.id ?? null },
    );
    return reply.status(200).send({ status: 'success', data: updated });
  });

  fastify.patch(
    '/:id/storefronts',
    {
      // Only the storefronts named in the body change, so a brand admin may
      // add or remove their own storefront on a shared product.
      config: { storeScope: 'body-only' },
      schema: {
        tags: ['Admin Products'],
        security: [{ bearerAuth: [] }],
        summary:
          'Add/remove storefronts on one product. Removing hides it there; the product is never deleted.',
      },
    },
    async (request, reply) => {
      const params = productIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid product ID', params.error.flatten());
      }
      const body = updateStorefrontsBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(
          'Invalid storefront payload',
          body.error.flatten(),
        );
      }

      const updated = await fastify.di.adminProductService.updateStorefronts(
        params.data.id,
        body.data,
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );

  fastify.post(
    '/bulk/storefronts',
    {
      schema: {
        tags: ['Admin Products'],
        security: [{ bearerAuth: [] }],
        summary:
          'Add/remove storefronts on many products at once (all-or-nothing; errors list every product that cannot change)',
      },
    },
    async (request, reply) => {
      const body = bulkUpdateStorefrontsBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(
          'Invalid storefront payload',
          body.error.flatten(),
        );
      }

      const { productIds, ...change } = body.data;
      const result = await fastify.di.adminProductService.bulkUpdateStorefronts(
        productIds,
        change,
      );
      return reply.status(200).send({
        status: 'success',
        data: result.updated,
        meta: { updated: result.updated.length },
      });
    },
  );

  fastify.delete('/:id', async (request, reply) => {
    const params = productIdParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid product ID', params.error.flatten());
    }

    await fastify.di.adminProductService.delete(params.data.id);
    return reply.status(200).send({
      status: 'success',
      data: { id: params.data.id, deleted: true },
    });
  });
};

export default adminProductsController;
