import { z } from 'zod';

import { normalizedStoreSchema } from '../../storefront/orders/dto';

export const contactStatusSchema = z.enum(['NEW', 'IN_PROGRESS', 'RESOLVED']);

export const contactIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const adminContactListQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  status: contactStatusSchema.optional(),
});

export const updateContactStatusBodySchema = z.object({
  status: contactStatusSchema,
});
