import type { FastifyPluginAsync } from 'fastify';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { flashSaleStores } from '../../../middleware/storeScopeLoaders';
import { BadRequestError } from '../../../utils/errors';
import {
  adminStoreQuerySchema,
  createFlashSaleBodySchema,
  marketingIdParamSchema,
  updateFlashSaleBodySchema,
} from './dto';

const adminFlashSalesController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'marketing.read', write: 'marketing.write' }));
  fastify.addHook('preHandler', storeScopeGuard({ loadRecordStores: flashSaleStores(fastify) }));

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Flash Sales'],
        security: [{ bearerAuth: [] }],
        summary: 'List all flash sales',
      },
    },
    async (request, reply) => {
      const query = adminStoreQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }
      const sales = await fastify.di.marketingService.listFlashSales(
        query.data.store,
        query.data.isActive,
      );
      return reply.status(200).send({ status: 'success', data: sales });
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        tags: ['Admin Flash Sales'],
        security: [{ bearerAuth: [] }],
        summary: 'Create flash sale',
      },
    },
    async (request, reply) => {
      const body = createFlashSaleBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid flash sale payload', body.error.flatten());
      }
      const created = await fastify.di.marketingService.createFlashSale(
        body.data,
      );
      return reply.status(201).send({ status: 'success', data: created });
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        tags: ['Admin Flash Sales'],
        security: [{ bearerAuth: [] }],
        summary: 'Update or toggle flash sale',
      },
    },
    async (request, reply) => {
      const params = marketingIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid flash sale ID', params.error.flatten());
      }
      const body = updateFlashSaleBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid flash sale payload', body.error.flatten());
      }
      const updated = await fastify.di.marketingService.updateFlashSale(
        params.data.id,
        body.data,
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );

  fastify.delete(
    '/:id',
    {
      schema: {
        tags: ['Admin Flash Sales'],
        security: [{ bearerAuth: [] }],
        summary: 'Delete flash sale',
      },
    },
    async (request, reply) => {
      const params = marketingIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid flash sale ID', params.error.flatten());
      }
      await fastify.di.marketingService.deleteFlashSale(params.data.id);
      return reply.status(200).send({
        status: 'success',
        data: { id: params.data.id, deleted: true },
      });
    },
  );
};

export default adminFlashSalesController;
