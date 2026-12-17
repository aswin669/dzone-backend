import type { PaymentMethod } from './order';

export type ShipmentStatus =
  | 'CREATED'
  | 'AWB_ASSIGNED'
  | 'PICKUP_SCHEDULED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'UNDELIVERED'
  | 'RTO_INITIATED'
  | 'RTO_DELIVERED'
  | 'CANCELLED'
  | 'LOST';

export interface ShipmentEventEntity {
  id: string;
  status: ShipmentStatus;
  rawStatus: string;
  location: string | null;
  description: string | null;
  occurredAt: Date;
  source: string;
}

export interface ShipmentEntity {
  id: string;
  orderId: string;
  provider: string;
  providerOrderId: string | null;
  providerShipmentId: string | null;
  awb: string | null;
  courierId: number | null;
  courierName: string | null;
  status: ShipmentStatus;
  rawStatus: string | null;
  paymentMode: PaymentMethod;
  codAmount: number;
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  freightCharge: number | null;
  labelUrl: string | null;
  manifestUrl: string | null;
  invoiceUrl: string | null;
  estimatedDelivery: Date | null;
  pickupScheduledAt: Date | null;
  pickedUpAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  lastEventAt: Date | null;
  lastPolledAt: Date | null;
  trackingUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
  events: ShipmentEventEntity[];
}

export interface PackageDims {
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

export interface PincodeCheck {
  pincode: string;
  /** False only when the provider says no courier serves it. */
  deliverable: boolean;
  codAvailable: boolean;
  /** Fastest courier estimate in days. */
  etaDays: number | null;
  /** False when the provider was not asked (not configured or unreachable). */
  checked: boolean;
}
