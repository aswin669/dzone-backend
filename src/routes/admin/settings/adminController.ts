import type { FastifyPluginAsync } from 'fastify';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import {
  courierPriceQuerySchema,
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

  fastify.get(
    '/:store/courier-price',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags: ['Admin Settings'],
        security: [{ bearerAuth: [] }],
        summary: "Shiprocket's current price to a pincode, whichever delivery pricing the store uses",
      },
    },
    async (request) => {
      const params = settingsStoreParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid store parameter', params.error.flatten());
      }
      const query = courierPriceQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError(query.error.issues[0]?.message ?? 'Invalid query parameters');
      }
      return {
        status: 'success',
        data: await fastify.di.shippingService.previewPrice(params.data.store, query.data),
      };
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
