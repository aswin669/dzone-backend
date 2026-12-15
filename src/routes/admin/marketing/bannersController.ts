import type { FastifyPluginAsync } from 'fastify';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { bannerStores } from '../../../middleware/storeScopeLoaders';
import { BadRequestError } from '../../../utils/errors';
import {
  adminStoreQuerySchema,
  createBannerBodySchema,
  marketingIdParamSchema,
  updateBannerBodySchema,
} from './dto';

const adminBannersController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'marketing.read', write: 'marketing.write' }));
  fastify.addHook('preHandler', storeScopeGuard({ loadRecordStores: bannerStores(fastify) }));

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Banners'],
        security: [{ bearerAuth: [] }],
        summary: 'List all banners',
      },
    },
    async (request, reply) => {
      const query = adminStoreQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }
      const banners = await fastify.di.marketingService.listBanners(
        query.data.store,
        query.data.isActive,
      );
      return reply.status(200).send({ status: 'success', data: banners });
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        tags: ['Admin Banners'],
        security: [{ bearerAuth: [] }],
        summary: 'Create banner',
      },
    },
    async (request, reply) => {
      const body = createBannerBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid banner payload', body.error.flatten());
      }
      const created = await fastify.di.marketingService.createBanner(body.data);
      return reply.status(201).send({ status: 'success', data: created });
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        tags: ['Admin Banners'],
        security: [{ bearerAuth: [] }],
        summary: 'Update banner, toggle isActive, or reorder',
      },
    },
    async (request, reply) => {
      const params = marketingIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid banner ID', params.error.flatten());
      }
      const body = updateBannerBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid banner payload', body.error.flatten());
      }
      const updated = await fastify.di.marketingService.updateBanner(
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
        tags: ['Admin Banners'],
        security: [{ bearerAuth: [] }],
        summary: 'Delete banner',
      },
    },
    async (request, reply) => {
      const params = marketingIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid banner ID', params.error.flatten());
      }
      await fastify.di.marketingService.deleteBanner(params.data.id);
      return reply.status(200).send({
        status: 'success',
        data: { id: params.data.id, deleted: true },
      });
    },
  );
};

export default adminBannersController;
