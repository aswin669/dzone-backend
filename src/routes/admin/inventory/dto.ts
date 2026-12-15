import { z } from 'zod';

import { normalizedStoreSchema } from '../../storefront/orders/dto';

export const inventoryMovementsQuerySchema = z.object({
  productId: z.string().cuid().optional(),
  orderId: z.string().cuid().optional(),
  reason: z
    .enum(['ORDER', 'ORDER_CANCEL', 'ADMIN_ADJUST', 'REFUND_RESTOCK', 'IMPORT'])
    .optional(),
  store: normalizedStoreSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const stockListQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  search: z.string().trim().min(1).max(100).optional(),
  level: z.enum(['all', 'low', 'out']).default('all'),
  threshold: z.coerce.number().int().min(0).max(100_000).default(5),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const adjustStockBodySchema = z.object({
  productId: z.string().cuid(),
  variantId: z.string().cuid().nullable().optional(),
  delta: z.coerce
    .number()
    .int()
    .min(-100_000)
    .max(100_000)
    .refine((n) => n !== 0, { message: 'Adjustment cannot be zero' }),
  note: z.string().trim().min(3).max(300),
});

export const reconcileQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
});

export const productIdParamSchema = z.object({
  id: z.string().cuid(),
});
