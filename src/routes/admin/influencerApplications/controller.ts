import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { z, ZodTypeAny } from 'zod';

import { adminStoreScope, requireAdmin, requirePermission } from '../../../middleware/auth';
import { BadRequestError, ForbiddenError } from '../../../utils/errors';
import { toRange } from '../affiliate/dto';
import {
  applicationListQuerySchema,
  approveBodySchema,
  idParamSchema,
  noteBodySchema,
  programConfigBodySchema,
  rejectBodySchema,
  requestInfoBodySchema,
} from './dto';

function parse<S extends ZodTypeAny>(schema: S, value: unknown, what: string): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new BadRequestError(`Invalid ${what}`, r.error.flatten());
  return r.data;
}

const actor = (request: FastifyRequest) => ({ adminUserId: request.admin?.id ?? null });
const TAGS = ['Admin Partner Applications'];

/**
 * Partner applications. `influencers.applications.review` reads, moves to
 * review, asks for information and adds notes; approving or rejecting also
 * needs `influencers.applications.decide`. Like the rest of the programme it
 * spans every storefront, so storefront-scoped admins are refused.
 */
const adminInfluencerApplicationsController: FastifyPluginAsync = async (fastify) => {
  const svc = fastify.di.influencerApplicationService;

  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', async (request) => {
    if (adminStoreScope(request)) {
      throw new ForbiddenError(
        'The influencer programme covers every storefront; ask for access to all storefronts',
      );
    }
  });

  const review = requirePermission('influencers.applications.review');
  const decide = requirePermission('influencers.applications.decide');
  const opts = (summary: string, ...guards: ReturnType<typeof requirePermission>[]) => ({
    preHandler: guards,
    schema: { tags: TAGS, security: [{ bearerAuth: [] }], summary },
  });

  // Programme settings ------------------------------------------------------
  fastify.get('/program', opts('Programme settings', requirePermission('influencers.read')), async () => {
    return { status: 'success', data: await svc.getConfig() };
  });

  fastify.put('/program', opts('Update programme settings', requirePermission('influencers.write')), async (request) => {
    const body = parse(programConfigBodySchema, request.body, 'programme settings');
    return { status: 'success', data: await svc.updateConfig(body, actor(request)) };
  });

  // Applications ------------------------------------------------------------
  fastify.get('/', opts('List applications with per-status counts', review), async (request) => {
    const q = parse(applicationListQuerySchema, request.query, 'query parameters');
    const { from, to, ...rest } = q;
    const result = await svc.list({ ...rest, ...toRange({ from, to }) });
    return { status: 'success', data: result.items, meta: result.meta, counts: result.counts };
  });

  fastify.get('/:id', opts('Application detail with timeline and notes', review), async (request) => {
    const { id } = parse(idParamSchema, request.params, 'application ID');
    return { status: 'success', data: await svc.detail(id) };
  });

  fastify.post('/:id/start-review', opts('Move a pending application to review', review), async (request) => {
    const { id } = parse(idParamSchema, request.params, 'application ID');
    return { status: 'success', data: await svc.startReview(id, actor(request)) };
  });

  fastify.post('/:id/request-info', opts('Ask the applicant for more information', review), async (request) => {
    const { id } = parse(idParamSchema, request.params, 'application ID');
    const body = parse(requestInfoBodySchema, request.body, 'request');
    return { status: 'success', data: await svc.requestInfo(id, body.message, actor(request)) };
  });

  fastify.post('/:id/notes', opts('Add an internal note', review), async (request, reply) => {
    const { id } = parse(idParamSchema, request.params, 'application ID');
    const body = parse(noteBodySchema, request.body, 'note');
    return reply.status(201).send({ status: 'success', data: await svc.addNote(id, body.body, actor(request)) });
  });

  fastify.post('/:id/approve', opts('Approve and create the partner', review, decide), async (request) => {
    const { id } = parse(idParamSchema, request.params, 'application ID');
    const body = parse(approveBodySchema, request.body ?? {}, 'approval');
    const coupon = body.coupon
      ? { ...body.coupon, expiryDate: new Date(`${body.coupon.expiryDate}T23:59:59.999Z`) }
      : null;
    return { status: 'success', data: await svc.approve(id, { ...body, coupon }, actor(request)) };
  });

  fastify.post('/:id/reject', opts('Reject with a reason', review, decide), async (request) => {
    const { id } = parse(idParamSchema, request.params, 'application ID');
    const body = parse(rejectBodySchema, request.body, 'rejection');
    return { status: 'success', data: await svc.reject(id, body.reason, actor(request)) };
  });
};

export default adminInfluencerApplicationsController;
