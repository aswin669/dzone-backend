import type { FastifyPluginAsync } from 'fastify';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import {
  analyticsDashboardQuerySchema,
  analyticsOverviewQuerySchema,
} from './dto';

const adminAnalyticsController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  // Sales figures are for those who may see the orders behind them.
  fastify.addHook('preHandler', requireAccess({ read: 'orders.read', write: 'orders.read' }));
  fastify.addHook('preHandler', storeScopeGuard());

  fastify.get(
    '/overview',
    {
      schema: {
        tags: ['Admin Analytics'],
        security: [{ bearerAuth: [] }],
        summary: 'Get revenue, order, customer, and low-stock analytics overview',
      },
    },
    async (request, reply) => {
      const query = analyticsOverviewQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const data = await fastify.di.analyticsService.getOverview(
        query.data.days,
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data });
    },
  );

  fastify.get(
    '/visitors',
    {
      schema: {
        tags: ['Admin Analytics'],
        security: [{ bearerAuth: [] }],
        summary: 'Get storefront visitor traffic, devices, sources, and top pages',
      },
    },
    async (request, reply) => {
      const query = analyticsOverviewQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const data = await fastify.di.analyticsService.getVisitorAnalytics(
        query.data.days,
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data });
    },
  );

  fastify.get(
    '/dashboard',
    {
      schema: {
        tags: ['Admin Analytics'],
        security: [{ bearerAuth: [] }],
        summary: 'Get dashboard KPIs, daily/monthly sales, top products, and category breakdown',
      },
    },
    async (request, reply) => {
      const query = analyticsDashboardQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const data = await fastify.di.analyticsService.getDashboard(
        query.data.days,
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data });
    },
  );
};

export default adminAnalyticsController;
