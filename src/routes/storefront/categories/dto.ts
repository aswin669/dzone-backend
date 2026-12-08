import { z } from 'zod';

import { storeSlugSchema } from '../../admin/categories/dto';

export const storefrontCategoryQuerySchema = z.object({
  store: storeSlugSchema.optional(),
});

export const storefrontCategorySlugParamSchema = z.object({
  slug: z.string().trim().min(1),
});
