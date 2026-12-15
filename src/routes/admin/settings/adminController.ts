import type { FastifyPluginAsync } from 'fastify';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import {
  settingsStoreParamSchema,
  settingsStoreQuerySchema,
  upsertStoreSettingsBodySchema,
} from './dto';

const adminSettingsController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: null, write: 'settings.write' }));
  fastify.addHook('preHandler', storeScopeGuard());

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Settings'],
        security: [{ bearerAuth: [] }],
        summary: 'Fetch full store settings',
      },
    },
    async (request, reply) => {
      const query = settingsStoreQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }
      const settings = await fastify.di.storeSettingsService.getAdminSettings(
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data: settings });
    },
  );

  fastify.put(
    '/:store',
    {
      schema: {
        tags: ['Admin Settings'],
        security: [{ bearerAuth: [] }],
        summary: 'Update or create store settings',
      },
    },
    async (request, reply) => {
      const params = settingsStoreParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid store parameter', params.error.flatten());
      }
      const body = upsertStoreSettingsBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid settings payload', body.error.flatten());
      }

      const updated = await fastify.di.storeSettingsService.upsertSettings(
        params.data.store,
        body.data,
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );
};

export default adminSettingsController;
