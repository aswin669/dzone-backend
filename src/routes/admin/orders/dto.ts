import { z } from 'zod';

import { normalizedStoreSchema } from '../../storefront/orders/dto';

export const orderStatusSchema = z.enum([
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
]);

export const paymentStatusSchema = z.enum([
  'PENDING',
  'PAID',
  'FAILED',
  'REFUNDED',
]);

export const adminOrderListQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  orderStatus: orderStatusSchema.optional(),
  paymentStatus: paymentStatusSchema.optional(),
  search: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminOrderIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const trackingStageSchema = z.object({
  name: z.string().trim().min(1),
  time: z.string().trim().min(1),
  done: z.boolean(),
  desc: z.string().trim(),
});

export const updateOrderStatusBodySchema = z
  .object({
    orderStatus: orderStatusSchema.optional(),
    paymentStatus: paymentStatusSchema.optional(),
    courier: z.string().trim().max(120).nullable().optional(),
    awb: z.string().trim().max(120).nullable().optional(),
    currentStage: z.coerce.number().int().min(1).max(10).optional(),
    trackingStages: z.array(trackingStageSchema).nullable().optional(),
    cancelReason: z.string().trim().min(1).max(500).optional(),
  })
  .refine(
    (data) =>
      data.orderStatus !== undefined ||
      data.paymentStatus !== undefined ||
      data.courier !== undefined ||
      data.awb !== undefined ||
      data.currentStage !== undefined ||
      data.trackingStages !== undefined,
    { message: 'At least one status or tracking field must be provided' },
  );
