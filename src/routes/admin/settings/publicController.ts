import type { FastifyPluginAsync } from 'fastify';

import { BadRequestError } from '../../../utils/errors';
import { settingsStoreQuerySchema } from './dto';

const publicSettingsController: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/',
    {
      schema: {
        tags: ['Storefront Settings'],
        summary: 'Fetch public storefront configuration',
      },
    },
    async (request, reply) => {
      const query = settingsStoreQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }
      const settings = await fastify.di.storeSettingsService.getPublicSettings(
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data: settings });
    },
  );
};

export default publicSettingsController;
