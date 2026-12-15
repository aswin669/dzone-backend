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
  'PARTIALLY_REFUNDED',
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

const money = z.coerce
  .number()
  .positive()
  .max(10_000_000)
  .refine((n) => Math.round(n * 100) === Number((n * 100).toFixed(6)), {
    message: 'Amount can have at most 2 decimal places',
  });

export const refundParamSchema = z.object({
  id: z.string().cuid(),
  refundId: z.string().cuid(),
});

export const createRefundBodySchema = z.object({
  amount: money,
  reason: z.string().trim().min(3).max(300),
  restockItems: z
    .array(
      z.object({
        orderItemId: z.string().cuid(),
        qty: z.coerce.number().int().min(1),
      }),
    )
    .max(100)
    .default([])
    .refine(
      (lines) => new Set(lines.map((l) => l.orderItemId)).size === lines.length,
      { message: 'Each order line may appear only once' },
    ),
  note: z.string().trim().max(500).optional(),
});

export const processRefundBodySchema = z.object({
  method: z.enum(['GATEWAY', 'MANUAL']).optional(),
  reference: z.string().trim().min(1).max(120).optional(),
  note: z.string().trim().max(500).optional(),
});

export const rejectRefundBodySchema = z.object({
  note: z.string().trim().min(1).max(500).optional(),
});

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const exportOrdersQuerySchema = z
  .object({
    store: normalizedStoreSchema.optional(),
    orderStatus: orderStatusSchema.optional(),
    paymentStatus: paymentStatusSchema.optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: '\'from\' must not be after \'to\'',
  });
