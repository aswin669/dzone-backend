import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { z, ZodTypeAny } from 'zod';

import {
  adminStoreScope,
  requireAccess,
  requireAdmin,
  requirePermission,
} from '../../../middleware/auth';
import { BadRequestError, ForbiddenError } from '../../../utils/errors';
import {
  clickListQuerySchema,
  commissionListQuerySchema,
  couponActiveBodySchema,
  couponListQuerySchema,
  createCouponBodySchema,
  createInfluencerBodySchema,
  createPayoutBodySchema,
  idParamSchema,
  influencerListQuerySchema,
  influencerStatusBodySchema,
  markPaidBodySchema,
  overviewQuerySchema,
  payoutListQuerySchema,
  reverseBodySchema,
  storeQuerySchema,
  toRange,
  updateInfluencerBodySchema,
} from './dto';

function parse<S extends ZodTypeAny>(schema: S, value: unknown, what: string): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new BadRequestError(`Invalid ${what}`, r.error.flatten());
  return r.data;
}

const actor = (request: FastifyRequest) => ({ adminUserId: request.admin?.id ?? null });
const TAGS = ['Admin Affiliate'];

/**
 * Influencers, referral clicks, coupons, commissions and payouts. The
 * programme spans every storefront (a referral counts on all three), so only
 * admins with access to every storefront may use it.
 */
const adminAffiliateController: FastifyPluginAsync = async (fastify) => {
  const svc = fastify.di.affiliateService;

  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'influencers.read', write: 'influencers.write' }));
  fastify.addHook('preHandler', async (request) => {
    if (adminStoreScope(request)) {
      throw new ForbiddenError(
        'The influencer programme covers every storefront; ask for access to all storefronts',
      );
    }
  });
  const payouts = requirePermission('affiliate.payouts');
  const opts = (summary: string) => ({ schema: { tags: TAGS, security: [{ bearerAuth: [] }], summary } });

  fastify.get('/overview', opts('Programme totals for a date range and storefront'), async (request) => {
    const q = parse(overviewQuerySchema, request.query, 'query parameters');
    return { status: 'success', data: await svc.overview({ ...toRange(q), store: q.store }) };
  });

  // Influencers -------------------------------------------------------------
  fastify.get('/influencers', opts('List influencers with performance'), async (request) => {
    const q = parse(influencerListQuerySchema, request.query, 'query parameters');
    const result = await svc.listInfluencers(q);
    return { status: 'success', data: result.items, meta: result.meta };
  });

  fastify.post('/influencers', opts('Add an influencer'), async (request, reply) => {
    const body = parse(createInfluencerBodySchema, request.body, 'influencer');
    const created = await svc.createInfluencer(body, actor(request));
    return reply.status(201).send({ status: 'success', data: created });
  });

  fastify.get('/influencers/:id', opts('Influencer detail, stats and last 6 months'), async (request) => {
    const { id } = parse(idParamSchema, request.params, 'influencer ID');
    const q = parse(storeQuerySchema, request.query, 'query parameters');
    return { status: 'success', data: await svc.getInfluencer(id, q.store) };
  });

  fastify.patch('/influencers/:id', opts('Edit an influencer'), async (request) => {
    const { id } = parse(idParamSchema, request.params, 'influencer ID');
    const body = parse(updateInfluencerBodySchema, request.body, 'influencer');
    return { status: 'success', data: await svc.updateInfluencer(id, body, actor(request)) };
  });

  fastify.post(
    '/influencers/:id/status',
    opts('Activate, deactivate or suspend; anything but ACTIVE stops tracking and pauses coupons'),
    async (request) => {
      const { id } = parse(idParamSchema, request.params, 'influencer ID');
      const body = parse(influencerStatusBodySchema, request.body, 'status');
      return {
        status: 'success',
        data: await svc.setStatus(id, body.status, body.reason ?? null, actor(request)),
      };
    },
  );

  // Coupons -----------------------------------------------------------------
  fastify.get('/coupons', opts('Coupons linked to influencers'), async (request) => {
    const q = parse(couponListQuerySchema, request.query, 'query parameters');
    return { status: 'success', data: await svc.listCoupons(q) };
  });

  fastify.post('/coupons', opts('Create a coupon credited to an influencer'), async (request, reply) => {
    const body = parse(createCouponBodySchema, request.body, 'coupon');
    const created = await svc.createCoupon(
      { ...body, expiryDate: new Date(`${body.expiryDate}T23:59:59.999Z`) },
      actor(request),
    );
    return reply.status(201).send({ status: 'success', data: created });
  });

  fastify.patch('/coupons/:id', opts('Turn an influencer coupon on or off'), async (request) => {
    const { id } = parse(idParamSchema, request.params, 'coupon ID');
    const body = parse(couponActiveBodySchema, request.body, 'coupon');
    return { status: 'success', data: await svc.setCouponActive(id, body.isActive, actor(request)) };
  });

  // Clicks ------------------------------------------------------------------
  fastify.get('/clicks', opts('Referral visits'), async (request) => {
    const q = parse(clickListQuerySchema, request.query, 'query parameters');
    const { from, to, ...rest } = q;
    const result = await svc.listClicks({ ...rest, ...toRange({ from, to }) });
    return { status: 'success', data: result.items, meta: result.meta };
  });

  // Commissions -------------------------------------------------------------
  fastify.get('/commissions', opts('Commissions'), async (request) => {
    const q = parse(commissionListQuerySchema, request.query, 'query parameters');
    const { from, to, ...rest } = q;
    const result = await svc.listCommissions({ ...rest, ...toRange({ from, to }) });
    return { status: 'success', data: result.items, meta: result.meta };
  });

  fastify.post(
    '/commissions/:id/approve',
    opts('Approve a pending commission now (skips the return window)'),
    async (request) => {
      const { id } = parse(idParamSchema, request.params, 'commission ID');
      return { status: 'success', data: await svc.approveCommission(id, actor(request)) };
    },
  );

  fastify.post('/commissions/:id/reverse', opts('Reverse a pending or approved commission'), async (request) => {
    const { id } = parse(idParamSchema, request.params, 'commission ID');
    const body = parse(reverseBodySchema, request.body, 'reversal');
    return { status: 'success', data: await svc.reverseCommission(id, body.reason, actor(request)) };
  });

  fastify.post(
    '/commissions/approve-due',
    opts('Run the approval job now: approve commissions whose return window has passed'),
    async () => ({ status: 'success', data: { approved: await svc.approveDue() } }),
  );

  // Payouts -----------------------------------------------------------------
  fastify.get('/payouts', opts('Payouts'), async (request) => {
    const q = parse(payoutListQuerySchema, request.query, 'query parameters');
    const result = await svc.listPayouts(q);
    return { status: 'success', data: result.items, meta: result.meta };
  });

  fastify.post(
    '/payouts',
    { ...opts('Pay approved commissions (optionally already paid)'), preHandler: payouts },
    async (request, reply) => {
      const body = parse(createPayoutBodySchema, request.body, 'payout');
      const created = await svc.createPayout(body, actor(request));
      return reply.status(201).send({ status: 'success', data: created });
    },
  );

  fastify.post(
    '/payouts/:id/mark-paid',
    { ...opts('Record the transfer for a pending payout'), preHandler: payouts },
    async (request) => {
      const { id } = parse(idParamSchema, request.params, 'payout ID');
      const body = parse(markPaidBodySchema, request.body, 'payout');
      return { status: 'success', data: await svc.markPayoutPaid(id, body.transactionRef, actor(request)) };
    },
  );

  fastify.post(
    '/payouts/:id/cancel',
    { ...opts('Cancel a pending payout; its commissions become payable again'), preHandler: payouts },
    async (request) => {
      const { id } = parse(idParamSchema, request.params, 'payout ID');
      return { status: 'success', data: await svc.cancelPayout(id, actor(request)) };
    },
  );
};

export default adminAffiliateController;
