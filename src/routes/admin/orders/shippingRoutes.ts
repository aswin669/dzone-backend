import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z, type ZodTypeAny } from 'zod';

import { adminStoreScope } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';

function parse<S extends ZodTypeAny>(schema: S, value: unknown, what: string): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new BadRequestError(`Invalid ${what}`, r.error.flatten());
  return r.data;
}

const idParam = z.object({ id: z.string().min(1).max(40) });
const packageSchema = z.object({
  weightGrams: z.number().int().positive().max(100_000),
  lengthCm: z.number().positive().max(500),
  widthCm: z.number().positive().max(500),
  heightCm: z.number().positive().max(500),
});
const createBody = z.object({ package: packageSchema.optional() }).default({});
const assignBody = z.object({ courierId: z.number().int().positive().nullable().optional() }).default({});
const docParam = idParam.extend({ kind: z.enum(['label', 'manifest', 'invoice']) });
const bulkBody = z.object({ orderIds: z.array(z.string().min(1).max(40)).min(1).max(50) });

const actor = (request: FastifyRequest) => ({ adminUserId: request.admin?.id ?? null });

/**
 * Shiprocket booking for one order. Registered inside the admin orders
 * plugin, so `orders.read` / `orders.update` and the storefront scope apply.
 */
export function registerShippingRoutes(fastify: FastifyInstance): void {
  const svc = fastify.di.shippingService;
  const opts = (summary: string) => ({
    schema: { tags: ['Admin Shipping'], security: [{ bearerAuth: [] }], summary },
  });

  fastify.get('/shipping/status', opts('Whether Shiprocket is configured'), async () => ({
    status: 'success',
    data: { enabled: svc.isEnabled(), pickupPincode: fastify.di.shippingProvider.pickupPincode() },
  }));

  fastify.post('/shipments/bulk', opts('Book several orders with the recommended courier'), async (request) => {
    const body = parse(bulkBody, request.body, 'orders');
    return { status: 'success', data: await svc.bulkShip(body.orderIds, actor(request), adminStoreScope(request)) };
  });

  fastify.get('/:id/shipment', opts('Shipment, history and suggested package'), async (request) => {
    const { id } = parse(idParam, request.params, 'order ID');
    return { status: 'success', data: await svc.getForOrder(id) };
  });

  fastify.post('/:id/shipment', opts('Book the order with Shiprocket and list couriers'), async (request, reply) => {
    const { id } = parse(idParam, request.params, 'order ID');
    const body = parse(createBody, request.body ?? {}, 'package');
    return reply.status(201).send({ status: 'success', data: await svc.createShipment(id, body.package, actor(request)) });
  });

  fastify.get('/:id/shipment/couriers', opts('Couriers for the booked parcel'), async (request) => {
    const { id } = parse(idParam, request.params, 'order ID');
    return { status: 'success', data: await svc.couriers(id) };
  });

  fastify.post('/:id/shipment/assign', opts('Assign a courier, schedule pickup and make the label'), async (request) => {
    const { id } = parse(idParam, request.params, 'order ID');
    const body = parse(assignBody, request.body ?? {}, 'courier');
    return { status: 'success', data: await svc.assignCourier(id, body.courierId ?? null, actor(request)) };
  });

  fastify.post('/:id/shipment/cancel', opts('Cancel a booking before pickup'), async (request) => {
    const { id } = parse(idParam, request.params, 'order ID');
    return { status: 'success', data: await svc.cancelShipment(id, actor(request)) };
  });

  fastify.post('/:id/shipment/refresh', opts('Fetch the latest tracking now'), async (request) => {
    const { id } = parse(idParam, request.params, 'order ID');
    return { status: 'success', data: await svc.refreshTracking(id) };
  });

  // POST so that generating a document counts as a write (orders.update).
  fastify.post('/:id/shipment/documents/:kind', opts('Label, manifest or invoice URL'), async (request) => {
    const { id, kind } = parse(docParam, request.params, 'document');
    return { status: 'success', data: { url: await svc.document(id, kind) } };
  });
}
