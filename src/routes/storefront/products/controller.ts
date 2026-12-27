import type { FastifyPluginAsync } from 'fastify';

import { LIMITS } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import {
  bestsellersQuerySchema,
  checkStockBodySchema,
  productDetailQuerySchema,
  productIdOrSlugParamSchema,
  storefrontProductListQuerySchema,
} from './dto';

const storefrontProductsController: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/',
    {
      schema: {
        tags: ['Storefront Products'],
        summary: 'List active products with filters & sorting',
      },
    },
    async (request, reply) => {
    const query = storefrontProductListQuerySchema.safeParse(request.query);
    if (!query.success) {
      throw new BadRequestError('Invalid query parameters', query.error.flatten());
    }

    const result = await fastify.di.storefrontProductService.listActive(
      query.data,
    );
    return reply.status(200).send({
      status: 'success',
      data: result.items,
      meta: result.meta,
    });
  });

  fastify.get(
    '/bestsellers',
    {
      schema: {
        tags: ['Storefront Products'],
        summary: 'Fetch cross-store bestsellers',
      },
    },
    async (request, reply) => {
    const query = bestsellersQuerySchema.safeParse(request.query);
    if (!query.success) {
      throw new BadRequestError('Invalid query parameters', query.error.flatten());
    }

    const items = await fastify.di.storefrontProductService.getBestsellers(
      query.data.limit,
      query.data.store,
    );
    return reply.status(200).send({
      status: 'success',
      data: items,
    });
  });

  fastify.post(
    '/check-stock',
    {
      config: LIMITS.stockCheck,
      schema: {
        tags: ['Storefront Products'],
        summary: 'Validate cart/wishlist item stock before checkout',
      },
    },
    async (request, reply) => {
    const body = checkStockBodySchema.safeParse(request.body);
    if (!body.success) {
      throw new BadRequestError('Invalid check-stock payload', body.error.flatten());
    }

    const result = await fastify.di.storefrontProductService.checkStock(
      body.data,
    );
    return reply.status(200).send({
      status: 'success',
      data: result,
    });
  });

  fastify.get(
    '/:idOrSlug',
    {
      schema: {
        tags: ['Storefront Products'],
        summary: 'Get active product details by ID or slug',
      },
    },
    async (request, reply) => {
    const params = productIdOrSlugParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid product identifier', params.error.flatten());
    }

    const query = productDetailQuerySchema.safeParse(request.query);
    if (!query.success) {
      throw new BadRequestError('Invalid query parameters', query.error.flatten());
    }

    const item = await fastify.di.storefrontProductService.getActiveByIdOrSlug(
      params.data.idOrSlug,
      query.data.store,
    );
    return reply.status(200).send({
      status: 'success',
      data: item,
    });
  });
};

export default storefrontProductsController;
