import type { FastifyPluginAsync } from 'fastify';

import { type JwtPayload, optionalAuth } from '../../../middleware/auth';
import { LIMITS } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import { validateCouponBodySchema } from './dto';

const storefrontCouponsController: FastifyPluginAsync = async (fastify) => {
  fastify.post(
    '/validate',
    {
      config: LIMITS.coupon,
      preHandler: [optionalAuth],
      schema: {
        tags: ['Storefront Coupons'],
        summary: 'Validate coupon code for store and subtotal',
      },
    },
    async (request, reply) => {
      const body = validateCouponBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid coupon validation payload', body.error.flatten());
      }

      const result = await fastify.di.couponService.validateCoupon({
        ...body.data,
        userId: (request.user as JwtPayload | undefined)?.sub ?? null,
      });
      return reply.status(200).send({ status: 'success', data: result });
    },
  );
};

export default storefrontCouponsController;
