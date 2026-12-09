import { z } from 'zod';

import { normalizedStoreSchema } from '../../../utils/validation';

export const analyticsOverviewQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  days: z.coerce.number().int().min(1).max(365).default(30),
});

export const analyticsDashboardQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  range: z.enum(['daily', 'monthly']).default('daily'),
  days: z.coerce.number().int().min(1).max(365).default(30),
});

export const trackVisitorBodySchema = z.object({
  store: normalizedStoreSchema,
  sessionId: z.string().trim().min(1).max(120),
  visitorId: z.string().trim().min(1).max(120),
  path: z.string().trim().min(1).max(500),
  title: z.string().trim().max(300).nullable().optional(),
  referrer: z.string().trim().max(1000).nullable().optional(),
  utmSource: z.string().trim().max(120).nullable().optional(),
  deviceType: z.string().trim().max(50).nullable().optional(),
  durationSeconds: z.coerce.number().int().min(0).max(86400).optional(),
});

export const exportOrdersQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  orderStatus: z
    .enum([
      'PENDING',
      'CONFIRMED',
      'PROCESSING',
      'SHIPPED',
      'DELIVERED',
      'CANCELLED',
    ])
    .optional(),
});
