import { Prisma, type Shipment, type ShipmentEvent } from '@prisma/client';

import type { PaymentMethod } from '../../domain/types/order';
import type { ShipmentEntity, ShipmentEventEntity, ShipmentStatus } from '../../domain/types/shipping';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

export const trackingUrlFor = (awb: string | null) =>
  awb ? `https://shiprocket.co/tracking/${encodeURIComponent(awb)}` : null;

const dec = (v: Prisma.Decimal | null) => (v === null ? null : Number(v));

function mapEvent(e: ShipmentEvent): ShipmentEventEntity {
  return {
    id: e.id,
    status: e.status as ShipmentStatus,
    rawStatus: e.rawStatus,
    location: e.location,
    description: e.description,
    occurredAt: e.occurredAt,
    source: e.source,
  };
}

function mapShipment(row: Shipment & { events?: ShipmentEvent[] }): ShipmentEntity {
  return {
    id: row.id,
    orderId: row.orderId,
    provider: row.provider,
    providerOrderId: row.providerOrderId,
    providerShipmentId: row.providerShipmentId,
    awb: row.awb,
    courierId: row.courierId,
    courierName: row.courierName,
    status: row.status as ShipmentStatus,
    rawStatus: row.rawStatus,
    paymentMode: row.paymentMode as PaymentMethod,
    codAmount: Number(row.codAmount),
    weightGrams: row.weightGrams,
    lengthCm: Number(row.lengthCm),
    widthCm: Number(row.widthCm),
    heightCm: Number(row.heightCm),
    freightCharge: dec(row.freightCharge),
    labelUrl: row.labelUrl,
    manifestUrl: row.manifestUrl,
    invoiceUrl: row.invoiceUrl,
    estimatedDelivery: row.estimatedDelivery,
    pickupScheduledAt: row.pickupScheduledAt,
    pickedUpAt: row.pickedUpAt,
    deliveredAt: row.deliveredAt,
    cancelledAt: row.cancelledAt,
    lastEventAt: row.lastEventAt,
    lastPolledAt: row.lastPolledAt,
    trackingUrl: trackingUrlFor(row.awb),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    events: (row.events ?? []).map(mapEvent),
  };
}

const withEvents = { events: { orderBy: { occurredAt: 'desc' as const } } };

export type ShipmentUpdate = Partial<
  Pick<
    Shipment,
    | 'providerOrderId'
    | 'providerShipmentId'
    | 'awb'
    | 'courierId'
    | 'courierName'
    | 'rawStatus'
    | 'labelUrl'
    | 'manifestUrl'
    | 'invoiceUrl'
    | 'estimatedDelivery'
    | 'pickupScheduledAt'
    | 'pickedUpAt'
    | 'deliveredAt'
    | 'cancelledAt'
    | 'lastEventAt'
    | 'lastPolledAt'
  >
> & { status?: ShipmentStatus; freightCharge?: number | null };

export const ACTIVE_SHIPMENT_STATUSES: ShipmentStatus[] = [
  'AWB_ASSIGNED',
  'PICKUP_SCHEDULED',
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'UNDELIVERED',
  'RTO_INITIATED',
];

export class ShipmentRepository {
  async create(
    data: {
      orderId: string;
      paymentMode: PaymentMethod;
      codAmount: number;
      weightGrams: number;
      lengthCm: number;
      widthCm: number;
      heightCm: number;
      createdById: string | null;
    },
    tx?: PrismaTransactionClient,
  ): Promise<ShipmentEntity> {
    const row = await (tx ?? prisma).shipment.create({ data, include: withEvents });
    return mapShipment(row);
  }

  async update(id: string, data: ShipmentUpdate, tx?: PrismaTransactionClient): Promise<ShipmentEntity> {
    const row = await (tx ?? prisma).shipment.update({
      where: { id },
      data: data as Prisma.ShipmentUpdateInput,
      include: withEvents,
    });
    return mapShipment(row);
  }

  /** Conditional status change; false when the status moved meanwhile. */
  async transition(
    id: string,
    from: ShipmentStatus[],
    data: ShipmentUpdate,
    tx?: PrismaTransactionClient,
  ): Promise<boolean> {
    const { count } = await (tx ?? prisma).shipment.updateMany({
      where: { id, status: { in: from } },
      data: data as Prisma.ShipmentUpdateManyMutationInput,
    });
    return count === 1;
  }

  async delete(id: string): Promise<void> {
    await prisma.shipment.delete({ where: { id } });
  }

  async findById(id: string, tx?: PrismaTransactionClient): Promise<ShipmentEntity | null> {
    const row = await (tx ?? prisma).shipment.findUnique({ where: { id }, include: withEvents });
    return row ? mapShipment(row) : null;
  }

  /** The order's live (not cancelled) shipment, if any. */
  async findActiveByOrder(orderId: string, tx?: PrismaTransactionClient): Promise<ShipmentEntity | null> {
    const row = await (tx ?? prisma).shipment.findFirst({
      where: { orderId, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'desc' },
      include: withEvents,
    });
    return row ? mapShipment(row) : null;
  }

  async listByOrder(orderId: string): Promise<ShipmentEntity[]> {
    const rows = await prisma.shipment.findMany({
      where: { orderId },
      orderBy: { createdAt: 'desc' },
      include: withEvents,
    });
    return rows.map(mapShipment);
  }

  async findByAwb(awb: string): Promise<ShipmentEntity | null> {
    const row = await prisma.shipment.findUnique({ where: { awb }, include: withEvents });
    return row ? mapShipment(row) : null;
  }

  /** Inserts the event unless the same status at the same time is stored already. */
  async addEvent(
    shipmentId: string,
    e: Omit<ShipmentEventEntity, 'id'>,
    tx?: PrismaTransactionClient,
  ): Promise<boolean> {
    const { count } = await (tx ?? prisma).shipmentEvent.createMany({
      data: [{ shipmentId, ...e }],
      skipDuplicates: true,
    });
    return count === 1;
  }

  /** Shipments in transit that have not been polled since `before`. */
  async findStale(before: Date, limit: number): Promise<ShipmentEntity[]> {
    const rows = await prisma.shipment.findMany({
      where: {
        status: { in: ACTIVE_SHIPMENT_STATUSES },
        awb: { not: null },
        OR: [{ lastPolledAt: null }, { lastPolledAt: { lt: before } }],
        AND: [{ OR: [{ lastEventAt: null }, { lastEventAt: { lt: before } }] }],
      },
      orderBy: { lastPolledAt: { sort: 'asc', nulls: 'first' } },
      take: limit,
      include: withEvents,
    });
    return rows.map(mapShipment);
  }
}
