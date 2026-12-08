import { z } from 'zod';

import { normalizedStoreSchema } from '../orders/dto';

export const createContactBodySchema = z.object({
  store: normalizedStoreSchema.nullable().optional(),
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().email('Valid email is required'),
  phone: z.string().trim().max(30).nullable().optional(),
  subject: z.string().trim().max(200).nullable().optional(),
  message: z.string().trim().min(1, 'Message is required').max(4000),
});
