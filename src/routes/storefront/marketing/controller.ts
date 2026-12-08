import type { FastifyPluginAsync } from 'fastify';

import { BadRequestError } from '../../../utils/errors';
import { marketingStoreQuerySchema } from './dto';

const storefrontMarketingController: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/banners',
    {
      schema: {
        tags: ['Storefront Marketing'],
        summary: 'Get active banners within schedule ordered by sortOrder',
      },
    },
    async (request, reply) => {
      const query = marketingStoreQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const banners = await fastify.di.marketingService.getActiveBanners(
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data: banners });
    },
  );

  fastify.get(
    '/flash-sales',
    {
      schema: {
        tags: ['Storefront Marketing'],
        summary: 'Get currently running flash sales with populated products',
      },
    },
    async (request, reply) => {
      const query = marketingStoreQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const sales = await fastify.di.marketingService.getActiveFlashSales(
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data: sales });
    },
  );

  fastify.get(
    '/deals',
    {
      schema: {
        tags: ['Storefront Marketing'],
        summary: 'Get active limited-time deals with product details',
      },
    },
    async (request, reply) => {
      const query = marketingStoreQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const deals = await fastify.di.marketingService.getActiveDeals(
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data: deals });
    },
  );
};

export default storefrontMarketingController;
