import { z } from 'zod';

export const inventoryMovementsQuerySchema = z.object({
  productId: z.string().cuid().optional(),
  orderId: z.string().cuid().optional(),
  reason: z
    .enum(['ORDER', 'ORDER_CANCEL', 'ADMIN_ADJUST', 'REFUND_RESTOCK', 'IMPORT'])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
