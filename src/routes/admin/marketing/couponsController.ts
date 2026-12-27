import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

import {
  adminStoreScope,
  requireAccess,
  requireAdmin,
  storeScopeGuard,
} from '../../../middleware/auth';
import { couponStores } from '../../../middleware/storeScopeLoaders';
import { BadRequestError, ForbiddenError } from '../../../utils/errors';
import {
  adminCouponListQuerySchema,
  createCouponBodySchema,
  marketingIdParamSchema,
  updateCouponBodySchema,
} from './dto';

/** No store means every storefront, which a brand-scoped admin may not grant. */
function assertMayUseStore(request: FastifyRequest, store: string | null | undefined): void {
  if (!store && adminStoreScope(request)) {
    throw new ForbiddenError('Choose one of your storefronts for this coupon');
  }
}

const adminCouponsController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'marketing.read', write: 'marketing.write' }));
  fastify.addHook('preHandler', storeScopeGuard({ loadRecordStores: couponStores(fastify) }));

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Coupons'],
        security: [{ bearerAuth: [] }],
        summary: 'List all coupons',
      },
    },
    async (request, reply) => {
      const query = adminCouponListQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }
      const coupons = await fastify.di.couponService.listCoupons(query.data);
      return reply.status(200).send({ status: 'success', data: coupons });
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        tags: ['Admin Coupons'],
        security: [{ bearerAuth: [] }],
        summary: 'Create coupon',
      },
    },
    async (request, reply) => {
      const body = createCouponBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid coupon payload', body.error.flatten());
      }
      assertMayUseStore(request, body.data.store);
      const created = await fastify.di.couponService.createCoupon(body.data);
      return reply.status(201).send({ status: 'success', data: created });
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        tags: ['Admin Coupons'],
        security: [{ bearerAuth: [] }],
        summary: 'Update or toggle coupon',
      },
    },
    async (request, reply) => {
      const params = marketingIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid coupon ID', params.error.flatten());
      }
      const body = updateCouponBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid coupon payload', body.error.flatten());
      }
      if (body.data.store !== undefined) assertMayUseStore(request, body.data.store);
      const updated = await fastify.di.couponService.updateCoupon(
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
        tags: ['Admin Coupons'],
        security: [{ bearerAuth: [] }],
        summary: 'Delete coupon',
      },
    },
    async (request, reply) => {
      const params = marketingIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid coupon ID', params.error.flatten());
      }
      await fastify.di.couponService.deleteCoupon(params.data.id);
      return reply.status(200).send({
        status: 'success',
        data: { id: params.data.id, deleted: true },
      });
    },
  );
};

export default adminCouponsController;
