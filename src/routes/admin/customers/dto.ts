import { z } from 'zod';

import { normalizedStoreSchema } from '../../storefront/orders/dto';

export const customerIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const customerStatusSchema = z.enum(['ACTIVE', 'BLOCKED']);

export const adminCustomerListQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  status: customerStatusSchema.optional(),
  search: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const updateAdminCustomerBodySchema = z
  .object({
    status: customerStatusSchema.optional(),
    tag: z.string().trim().max(80).nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .refine(
    (data) =>
      data.status !== undefined ||
      data.tag !== undefined ||
      data.notes !== undefined,
    { message: 'At least one of status, tag, or notes must be provided' },
  );
