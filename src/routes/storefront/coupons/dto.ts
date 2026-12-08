import { z } from 'zod';

import { normalizedStoreSchema } from '../orders/dto';

export const validateCouponBodySchema = z.object({
  code: z.string().trim().min(1, 'Coupon code is required'),
  store: normalizedStoreSchema.optional(),
  subtotal: z.coerce.number().nonnegative(),
});
