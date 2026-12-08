import { z } from 'zod';

import { normalizedStoreSchema } from '../../../utils/validation';

export const storefrontCategoryQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  search: z.string().trim().min(1).optional(),
});

export const storefrontCategorySlugParamSchema = z.object({
  slug: z.string().trim().min(1),
});
