import { z } from 'zod';

import { normalizedStoreSchema } from '../../storefront/orders/dto';

export const reviewIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const adminReviewListQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  productId: z.string().cuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const moderateReviewBodySchema = z
  .object({
    status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
    isFeatured: z.boolean().optional(),
  })
  .refine(
    (data) => data.status !== undefined || data.isFeatured !== undefined,
    { message: 'At least one of status or isFeatured must be provided' },
  );
