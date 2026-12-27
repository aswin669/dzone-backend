import fs from 'fs';
import path from 'path';

import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance } from 'fastify';

import { registerDi } from './infrastructure/di';
import { prisma } from './infrastructure/prisma';
import { registerPublicCache } from './middleware/publicCache';
import { clientIp, rateLimitError, rateLimitKey } from './middleware/rateLimits';
import adminAnalyticsRoutes from './routes/admin/analytics';
import adminCategoryRoutes from './routes/admin/categories';
import adminContactsRoutes from './routes/admin/contacts';
import adminCustomerRoutes from './routes/admin/customers';
import adminInventoryRoutes from './routes/admin/inventory';
import adminBannersRoutes from './routes/admin/marketing/bannersController';
import adminCouponsRoutes from './routes/admin/marketing/couponsController';
import adminDealsRoutes from './routes/admin/marketing/dealsController';
import adminFlashSalesRoutes from './routes/admin/marketing/flashSalesController';
import adminAuditLogsRoutes from './routes/admin/operations/auditController';
import adminLoginHistoryRoutes from './routes/admin/operations/loginHistoryController';
import adminNotificationsRoutes from './routes/admin/operations/notificationsController';
import adminSearchRoutes from './routes/admin/operations/searchController';
import adminOrderRoutes from './routes/admin/orders';
import adminProductRoutes from './routes/admin/products';
import adminRbacAuthRoutes from './routes/admin/rbac/authController';
import adminReviewsRoutes from './routes/admin/reviews';
import adminRolesRoutes from './routes/admin/rbac/rolesController';
import adminUsersRoutes from './routes/admin/rbac/usersController';
import adminSettingsRoutes from './routes/admin/settings/adminController';
import publicSettingsRoutes from './routes/admin/settings/publicController';
import adminUploadRoutes from './routes/admin/upload';
import storefrontAccountRoutes from './routes/storefront/account';
import storefrontAnalyticsRoutes from './routes/storefront/analytics';
import storefrontAuthRoutes from './routes/storefront/auth';
import storefrontCartRoutes from './routes/storefront/cart';
import storefrontCategoryRoutes from './routes/storefront/categories';
import storefrontContactRoutes from './routes/storefront/contact';
import storefrontCouponsRoutes from './routes/storefront/coupons';
import storefrontHomeRoutes from './routes/storefront/home';
import storefrontMarketingRoutes from './routes/storefront/marketing';
import storefrontOrderRoutes from './routes/storefront/orders';
import storefrontPaymentRoutes from './routes/storefront/payments';
import storefrontAffiliateRoutes from './routes/storefront/affiliate/controller';
import adminAffiliateRoutes from './routes/admin/affiliate/controller';
import storefrontApplicationsRoutes from './routes/storefront/affiliate/applications';
import adminInfluencerApplicationsRoutes from './routes/admin/influencerApplications/controller';
import { logisticsWebhookController, storefrontShippingController } from './routes/storefront/shipping/controller';
import rateLimit from '@fastify/rate-limit';
import storefrontProductRoutes from './routes/storefront/products';
import storefrontReviewsRoutes from './routes/storefront/reviews';
import storefrontWishlistRoutes from './routes/storefront/wishlist';
import { AppError } from './utils/errors';
import adminReturnsRoutes from './routes/admin/returns/controller';
import adminNewsletterRoutes from './routes/admin/newsletter/controller';
import storefrontNewsletterRoutes from './routes/storefront/newsletter/controller';
import helmet from '@fastify/helmet';

/** "body/email must match format" in words a shopper understands. */
function schemaMessage(v: { instancePath?: string; params?: { missingProperty?: string } }): string {
  const raw = v.params?.missingProperty ?? v.instancePath?.split('/').pop() ?? '';
  const field = raw.replace(/([A-Z])/g, ' $1').trim().toLowerCase();
  if (!field) return 'Please check the details you entered';
  return v.params?.missingProperty ? `Please enter your ${field}` : `Please enter a valid ${field}`;
}

export async function buildApp(): Promise<FastifyInstance> {
  const fastify = Fastify({
    logger: process.env.NODE_ENV !== 'test',
    // The default of 100 rejects products whose slug (made from the name) is longer.
    routerOptions: { maxParamLength: 500 },
  });

  await fastify.register(helmet, {
    // JSON API; the pages that use it live on other origins, as do the images.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // The API docs page (/docs) needs its inline styles.
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        frameAncestors: ["'none'"],
      },
    },
  });

  await fastify.register(cors, {
    origin: process.env.CORS_ORIGIN ?? '*',
    // Browsers repeat the preflight before every cart or account call without this.
    maxAge: 7200,
  });

  // Tests change data directly in the database, so there it is off by default.
  registerPublicCache(
    fastify,
    Number(
      process.env.PUBLIC_CACHE_SECONDS ||
        (process.env.NODE_ENV === 'test' ? 0 : 60),
    ),
  );

  await fastify.register(swagger, {
    openapi: {
      info: {
        title: 'D-Zone Backend API',
        description:
          'Catalog, Inventory & Storefront APIs for DREAM MOTO and DECORE DREAMS',
        version: '1.0.0',
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    },
  });

  await fastify.register(swaggerUi, {
    routePrefix: '/docs',
  });

  await fastify.register(jwt, {
    secret: process.env.JWT_SECRET ?? 'dev-jwt-secret-change-me',
  });

  await fastify.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10 MB
    },
  });

  const uploadDir = path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  await fastify.register(fastifyStatic, {
    root: uploadDir,
    prefix: '/uploads/',
    decorateReply: false,
  });

  registerDi(fastify);
  // Opt-in per route (config.rateLimit); nothing else is limited.
  // Under test every request comes from one IP, so limits apply only to
  // requests that opt in with `x-test-rate-limit: on`.
  await fastify.register(rateLimit, {
    global: false,
    keyGenerator: rateLimitKey,
    errorResponseBuilder: rateLimitError,
    ...(process.env.NODE_ENV === 'test'
      ? { allowList: (req: { headers: Record<string, unknown> }) => req.headers['x-test-rate-limit'] !== 'on' }
      : {}),
  });

  fastify.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        status: 'error',
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      });
    }

    const fastifyErr = error as {
      statusCode?: number;
      message?: string;
      validation?: Array<{ instancePath?: string; keyword?: string; params?: { missingProperty?: string } }>;
    };
    if (fastifyErr.validation?.length) {
      return reply.status(400).send({
        status: 'error',
        code: 'BAD_REQUEST',
        message: schemaMessage(fastifyErr.validation[0]),
      });
    }
    if (fastifyErr.statusCode && fastifyErr.statusCode < 500) {
      return reply.status(fastifyErr.statusCode).send({
        status: 'error',
        code: 'REQUEST_ERROR',
        message: fastifyErr.message ?? 'Request error',
      });
    }

    fastify.log.error(error);
    return reply.status(500).send({
      status: 'error',
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
    });
  });

  fastify.get('/health', async () => ({ status: 'ok' }));

  // Admin routes (/api/admin/*)
  await fastify.register(adminRbacAuthRoutes, { prefix: '/api/admin/auth' });
  await fastify.register(adminRolesRoutes, { prefix: '/api/admin/roles' });
  await fastify.register(adminUsersRoutes, { prefix: '/api/admin/users' });
  await fastify.register(adminSettingsRoutes, {
    prefix: '/api/admin/settings',
  });
  await fastify.register(adminCategoryRoutes, {
    prefix: '/api/admin/categories',
  });
  await fastify.register(adminProductRoutes, { prefix: '/api/admin/products' });
  await fastify.register(adminInventoryRoutes, {
    prefix: '/api/admin/inventory',
  });
  await fastify.register(adminOrderRoutes, { prefix: '/api/admin/orders' });
  await fastify.register(adminCustomerRoutes, {
    prefix: '/api/admin/customers',
  });
  await fastify.register(adminReviewsRoutes, { prefix: '/api/admin/reviews' });
  await fastify.register(adminAnalyticsRoutes, {
    prefix: '/api/admin/analytics',
  });
  await fastify.register(adminContactsRoutes, {
    prefix: '/api/admin/contacts',
  });
  await fastify.register(adminBannersRoutes, { prefix: '/api/admin/banners' });
  await fastify.register(adminFlashSalesRoutes, {
    prefix: '/api/admin/flash-sales',
  });
  await fastify.register(adminDealsRoutes, { prefix: '/api/admin/deals' });
  await fastify.register(adminCouponsRoutes, { prefix: '/api/admin/coupons' });
  await fastify.register(adminAuditLogsRoutes, {
    prefix: '/api/admin/audit-logs',
  });
  await fastify.register(adminLoginHistoryRoutes, {
    prefix: '/api/admin/login-history',
  });
  await fastify.register(adminNotificationsRoutes, {
    prefix: '/api/admin/notifications',
  });
  await fastify.register(adminSearchRoutes, { prefix: '/api/admin/search' });
  await fastify.register(adminUploadRoutes, { prefix: '/api/admin/upload' });

  // Public & Customer Storefront routes (/api/*)
  await fastify.register(storefrontAuthRoutes, { prefix: '/api/auth' });
  await fastify.register(storefrontAnalyticsRoutes, {
    prefix: '/api/analytics',
  });
  await fastify.register(storefrontAccountRoutes, { prefix: '/api/account' });
  await fastify.register(storefrontCategoryRoutes, {
    prefix: '/api/categories',
  });
  await fastify.register(storefrontProductRoutes, { prefix: '/api/products' });
  await fastify.register(storefrontHomeRoutes, { prefix: '/api/home' });
  await fastify.register(storefrontOrderRoutes, { prefix: '/api/orders' });
  await fastify.register(storefrontShippingController, { prefix: '/api/shipping' });
  await fastify.register(logisticsWebhookController, { prefix: '/api/logistics' });
  await fastify.register(storefrontPaymentRoutes, { prefix: '/api/payments' });
  await fastify.register(storefrontAffiliateRoutes, { prefix: '/api/affiliate' });
  await fastify.register(adminAffiliateRoutes, { prefix: '/api/admin/affiliate' });
  await fastify.register(storefrontApplicationsRoutes, { prefix: '/api/affiliate' });
  await fastify.register(adminInfluencerApplicationsRoutes, {
    prefix: '/api/admin/influencer-applications',
  });

  // Commission approval: PENDING -> APPROVED once the return window after
  // delivery has passed. Idempotent, so running on several instances is safe.
  if (process.env.NODE_ENV !== 'test') {
    const minutes = Number(process.env.AFFILIATE_JOB_INTERVAL_MINUTES ?? 60);
    if (Number.isFinite(minutes) && minutes > 0) {
      let timer: NodeJS.Timeout | null = null;
      const run = () =>
        fastify.di.affiliateService
          .approveDue()
          .then((n) => {
            if (n > 0) fastify.log.info({ approved: n }, 'affiliate commissions approved');
          })
          .catch((err) => fastify.log.error(err, 'affiliate approval job failed'));
      fastify.addHook('onReady', async () => {
        void run();
        timer = setInterval(run, minutes * 60_000);
        timer.unref();
      });
      fastify.addHook('onClose', async () => {
        if (timer) clearInterval(timer);
      });
    }
  }

  // Payments: capture gateway orders paid without a webhook, and cancel
  // ONLINE orders left unpaid past PAYMENT_WINDOW_MINUTES (stock returns).
  if (process.env.NODE_ENV !== 'test') {
    const minutes = Number(process.env.PAYMENT_RECONCILE_INTERVAL_MINUTES ?? 10);
    if (Number.isFinite(minutes) && minutes > 0) {
      let timer: NodeJS.Timeout | null = null;
      const run = () =>
        fastify.di.paymentService
          .reconcile()
          .then((r) => {
            if (r.captured || r.expired) fastify.log.info(r, 'payments reconciled');
          })
          .catch((err) => fastify.log.error(err, 'payment reconciliation failed'));
      fastify.addHook('onReady', async () => {
        timer = setInterval(run, minutes * 60_000);
        timer.unref();
      });
      fastify.addHook('onClose', async () => {
        if (timer) clearInterval(timer);
      });
    }
  }

  // Shipping: re-check parcels with no courier update for 6 hours, in case a
  // tracking webhook was missed.
  if (process.env.NODE_ENV !== 'test') {
    const minutes = Number(process.env.SHIPPING_POLL_INTERVAL_MINUTES ?? 60);
    if (Number.isFinite(minutes) && minutes > 0) {
      let timer: NodeJS.Timeout | null = null;
      const run = () =>
        fastify.di.shippingService
          .pollStale()
          .then((n) => {
            if (n > 0) fastify.log.info({ updated: n }, 'shipments updated from tracking poll');
          })
          .catch((err) => fastify.log.error(err, 'shipment tracking poll failed'));
      fastify.addHook('onReady', async () => {
        timer = setInterval(run, minutes * 60_000);
        timer.unref();
      });
      fastify.addHook('onClose', async () => {
        if (timer) clearInterval(timer);
      });
    }
  }

  // Email outbox: resend mail that failed or was queued but not sent (e.g.
  // the process stopped between commit and send). Gives up after 5 attempts.
  if (process.env.NODE_ENV !== 'test') {
    const minutes = Number(process.env.EMAIL_RETRY_INTERVAL_MINUTES ?? 10);
    if (Number.isFinite(minutes) && minutes > 0) {
      let timer: NodeJS.Timeout | null = null;
      const run = () =>
        fastify.di.emailOutbox
          .retryDue()
          .then((n) => {
            if (n > 0) fastify.log.info({ retried: n }, 'email outbox retried');
          })
          .catch((err) => fastify.log.error(err, 'email outbox retry failed'));
      fastify.addHook('onReady', async () => {
        timer = setInterval(run, minutes * 60_000);
        timer.unref();
      });
      fastify.addHook('onClose', async () => {
        if (timer) clearInterval(timer);
      });
    }
  }
  await fastify.register(storefrontMarketingRoutes, {
    prefix: '/api/marketing',
  });
  await fastify.register(storefrontCouponsRoutes, { prefix: '/api/coupons' });
  await fastify.register(publicSettingsRoutes, { prefix: '/api/settings' });
  await fastify.register(storefrontReviewsRoutes, { prefix: '/api' });
  await fastify.register(storefrontWishlistRoutes, { prefix: '/api/wishlist' });
  await fastify.register(storefrontCartRoutes, { prefix: '/api/cart' });
  await fastify.register(adminReturnsRoutes, { prefix: '/api/admin/returns' });
  await fastify.register(adminNewsletterRoutes, { prefix: '/api/admin/newsletter' });
  await fastify.register(storefrontNewsletterRoutes, { prefix: '/api/newsletter' });
  await fastify.register(storefrontContactRoutes, { prefix: '/api/contact' });

  fastify.addHook('onResponse', async (request, reply) => {
    if (
      request.admin &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
      reply.statusCode >= 200 &&
      reply.statusCode < 300 &&
      request.url.startsWith('/api/admin/') &&
      !request.url.startsWith('/api/admin/notifications')
    ) {
      const cleanPath = request.url.split('?')[0];
      const segments = cleanPath.replace('/api/admin/', '').split('/');
      const resource = segments[0] ?? 'admin';
      const resourceId =
        segments[1] && segments[1].length >= 10 ? segments[1] : null;
      const action = `${resource.toUpperCase()}_${request.method}`;

      await fastify.di.auditRepo
        .recordAuditLog({
          adminUserId: request.admin.id,
          action,
          resource,
          resourceId,
          ipAddress: clientIp(request),
          userAgent:
            typeof request.headers['user-agent'] === 'string'
              ? request.headers['user-agent']
              : null,
          details: { path: cleanPath, statusCode: reply.statusCode },
        })
        .catch(() => {});
    }
  });

  fastify.addHook('onClose', async () => {
    await prisma.$disconnect();
  });

  return fastify;
}
