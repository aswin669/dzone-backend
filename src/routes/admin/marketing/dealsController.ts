import type { FastifyPluginAsync } from 'fastify';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { dealStores } from '../../../middleware/storeScopeLoaders';
import { BadRequestError } from '../../../utils/errors';
import {
  adminStoreQuerySchema,
  createDealBodySchema,
  marketingIdParamSchema,
  updateDealBodySchema,
} from './dto';

const adminDealsController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'marketing.read', write: 'marketing.write' }));
  fastify.addHook('preHandler', storeScopeGuard({ loadRecordStores: dealStores(fastify) }));

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Limited Deals'],
        security: [{ bearerAuth: [] }],
        summary: 'List all limited deals',
      },
    },
    async (request, reply) => {
      const query = adminStoreQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }
      const deals = await fastify.di.marketingService.listDeals(
        query.data.store,
        query.data.isActive,
      );
      return reply.status(200).send({ status: 'success', data: deals });
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        tags: ['Admin Limited Deals'],
        security: [{ bearerAuth: [] }],
        summary: 'Create limited deal',
      },
    },
    async (request, reply) => {
      const body = createDealBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid limited deal payload', body.error.flatten());
      }
      const created = await fastify.di.marketingService.createDeal(body.data);
      return reply.status(201).send({ status: 'success', data: created });
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        tags: ['Admin Limited Deals'],
        security: [{ bearerAuth: [] }],
        summary: 'Update or toggle limited deal',
      },
    },
    async (request, reply) => {
      const params = marketingIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid deal ID', params.error.flatten());
      }
      const body = updateDealBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid limited deal payload', body.error.flatten());
      }
      const updated = await fastify.di.marketingService.updateDeal(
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
        tags: ['Admin Limited Deals'],
        security: [{ bearerAuth: [] }],
        summary: 'Delete limited deal',
      },
    },
    async (request, reply) => {
      const params = marketingIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid deal ID', params.error.flatten());
      }
      await fastify.di.marketingService.deleteDeal(params.data.id);
      return reply.status(200).send({
        status: 'success',
        data: { id: params.data.id, deleted: true },
      });
    },
  );
};

export default adminDealsController;
