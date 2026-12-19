import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { BadRequestError } from '../../../utils/errors';
import { storeSlugSchema } from '../../admin/categories/dto';

const homeQuerySchema = z.object({ store: storeSlugSchema });

const storefrontHomeController: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/',
    {
      schema: {
        tags: ['Storefront Home'],
        summary:
          "A storefront's home page in one call: banners, categories, deals, top picks, bestsellers, new arrivals, price bands and category rows",
      },
    },
    async (request, reply) => {
      const query = homeQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }
      const home = await fastify.di.storefrontHomeService.getHome(query.data.store);
      // Short browser/CDN cache: admin changes show within a minute.
      reply.header('Cache-Control', 'public, max-age=60');
      return reply.status(200).send({ status: 'success', data: home });
    },
  );
};

export default storefrontHomeController;
