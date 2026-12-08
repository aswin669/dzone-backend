import type { FastifyPluginAsync } from 'fastify';

import { BadRequestError } from '../../../utils/errors';
import {
  storefrontCategoryQuerySchema,
  storefrontCategorySlugParamSchema,
} from './dto';

const storefrontCategoriesController: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/',
    {
      schema: {
        tags: ['Storefront Categories'],
        summary: 'List active categories',
      },
    },
    async (request, reply) => {
    const query = storefrontCategoryQuerySchema.safeParse(request.query);
    if (!query.success) {
      throw new BadRequestError('Invalid query parameters', query.error.flatten());
    }

    const categories = await fastify.di.storefrontCategoryService.listActive(
      query.data.store,
      query.data.search,
    );
    return reply.status(200).send({
      status: 'success',
      data: categories,
    });
  });

  fastify.get(
    '/:slug',
    {
      schema: {
        tags: ['Storefront Categories'],
        summary: 'Get active category by slug',
      },
    },
    async (request, reply) => {
    const params = storefrontCategorySlugParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid category slug', params.error.flatten());
    }

    const query = storefrontCategoryQuerySchema.safeParse(request.query);
    if (!query.success) {
      throw new BadRequestError('Invalid query parameters', query.error.flatten());
    }

    const category = await fastify.di.storefrontCategoryService.getActiveBySlug(
      params.data.slug,
      query.data.store,
    );
    return reply.status(200).send({
      status: 'success',
      data: category,
    });
  });
};

export default storefrontCategoriesController;
