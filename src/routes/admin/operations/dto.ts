import { z } from 'zod';

import { normalizedStoreSchema } from '../../../utils/validation';

export const auditLogsQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  action: z.string().trim().min(1).optional(),
  adminUserId: z.string().cuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const loginHistoryQuerySchema = z.object({
  adminUserId: z.string().cuid().optional(),
  status: z.enum(['SUCCESS', 'FAILED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const notificationsQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  unreadOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const notificationIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const readAllNotificationsBodySchema = z
  .object({
    store: normalizedStoreSchema.optional(),
  })
  .optional();

export const adminGlobalSearchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Search query q is required').max(120),
  store: normalizedStoreSchema.optional(),
  limit: z.coerce.number().int().min(1).max(20).default(5),
});
