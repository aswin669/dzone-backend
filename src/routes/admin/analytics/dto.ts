import { z } from 'zod';

import { normalizedStoreSchema } from '../../storefront/orders/dto';

export const analyticsOverviewQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  days: z.coerce.number().int().min(1).max(365).default(30),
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
