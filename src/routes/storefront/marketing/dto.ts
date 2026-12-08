import { z } from 'zod';

import { normalizedStoreSchema } from '../orders/dto';

export const marketingStoreQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
});
