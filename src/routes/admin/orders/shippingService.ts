import crypto from 'crypto';

import type { IAuditAndOperationsRepository } from '../../../domain/repositories/IAuditRepository';
import type { IOrderRepository } from '../../../domain/repositories/IOrderRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type { IStoreSettingsRepository } from '../../../domain/repositories/IStoreSettingsRepository';
import type { IOrderService } from '../../../domain/services/IOrderService';
import type { CourierOption, IShippingProvider, TrackingScan } from '../../../domain/services/IShippingProvider';
import type { StoreSlug } from '../../../domain/types/catalog';
import type { OrderEntity, PaymentMethod, TrackingStage } from '../../../domain/types/order';
import type { PackageDims, PincodeCheck, ShipmentEntity, ShipmentStatus } from '../../../domain/types/shipping';
import { trackingUrlFor, type ShipmentRepository } from '../../../infrastructure/repositories/shipment';
import { parseShiprocketDate } from '../../../services/ShiprocketClient';
import {
  AppError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
} from '../../../utils/errors';
import { type PrismaTransactionClient, runTransaction } from '../../../utils/transaction';

const DAY_MS = 86_400_000;
/** How long a courier price is reused: long enough that the order charges what checkout showed. */
const RATE_TTL_MS = 6 * 3_600_000;
const STORE_NAMES: Record<string, string> = {
  'd-zone': 'D-Zone',
  'dream-moto': 'Dream Moto',
  'dream-decore': 'Decore Dreams',
};

export const DEFAULT_PACKAGE: PackageDims = { weightGrams: 500, lengthCm: 20, widthCm: 15, heightCm: 10 };

/** Carrier status text (Shiprocket labels vary) to our status; null when unknown. */
export function mapCarrierStatus(raw: string | null | undefined): ShipmentStatus | null {
  const s = (raw ?? '').toUpperCase().replace(/[_-]+/g, ' ').trim();
  if (!s) return null;
  if (s.includes('RTO')) {
    return s.includes('DELIVERED') ? 'RTO_DELIVERED' : 'RTO_INITIATED';
  }
  if (s.includes('CANCEL')) return 'CANCELLED';
  if (s.includes('UNDELIVERED') || s.includes('NDR') || s.includes('DELIVERY FAILED') || s.includes('FAILED DELIVERY')) {
    return 'UNDELIVERED';
  }
  if (s.includes('OUT FOR DELIVERY')) return 'OUT_FOR_DELIVERY';
  if (s.includes('DELIVERED')) return 'DELIVERED';
  if (s.includes('LOST') || s.includes('DAMAGED') || s.includes('DESTROYED')) return 'LOST';
  if (s.includes('PICKED UP') || s.includes('PICKUP DONE')) return 'PICKED_UP';
  if (s.includes('IN TRANSIT') || s.includes('SHIPPED') || s.includes('REACHED') || s.includes('MISROUTED') || s.includes('DELAYED')) {
    return 'IN_TRANSIT';
  }
  if (s.includes('PICKUP') || s.includes('MANIFEST')) return 'PICKUP_SCHEDULED';
  if (s.includes('AWB ASSIGNED')) return 'AWB_ASSIGNED';
  return null;
}

const RANK: Record<ShipmentStatus, number> = {
  CREATED: 0,
  AWB_ASSIGNED: 1,
  PICKUP_SCHEDULED: 2,
  PICKED_UP: 3,
  IN_TRANSIT: 4,
  OUT_FOR_DELIVERY: 5,
  UNDELIVERED: 5,
  DELIVERED: 6,
  RTO_INITIATED: 7,
  RTO_DELIVERED: 8,
  LOST: 8,
  CANCELLED: 9,
};
const TERMINAL: ShipmentStatus[] = ['DELIVERED', 'RTO_DELIVERED', 'CANCELLED', 'LOST'];
const BEFORE_PICKUP: ShipmentStatus[] = ['CREATED', 'AWB_ASSIGNED', 'PICKUP_SCHEDULED'];
/** With the courier: the order can no longer simply be cancelled. */
const WITH_COURIER: ShipmentStatus[] = ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'UNDELIVERED', 'RTO_INITIATED', 'DELIVERED'];

export function canMove(from: ShipmentStatus, to: ShipmentStatus): boolean {
  if (from === to || TERMINAL.includes(from)) return false;
  if (from === 'RTO_INITIATED') return to === 'RTO_DELIVERED' || to === 'LOST';
  if (to === 'RTO_INITIATED' || to === 'RTO_DELIVERED' || to === 'LOST') return true;
  if (to === 'CANCELLED') return BEFORE_PICKUP.includes(from);
  return RANK[to] >= RANK[from];
}

/** The five stages the storefront tracking pages draw. */
export function trackingStagesFor(
  orderCreatedAt: Date,
  s: Pick<ShipmentEntity, 'status' | 'courierName' | 'awb' | 'pickupScheduledAt' | 'pickedUpAt' | 'deliveredAt' | 'lastEventAt'> | null,
): { stages: TrackingStage[]; currentStage: number } {
  const at = (d: Date | null | undefined) => (d ? d.toISOString() : 'Pending');
  const st = s?.status ?? 'CREATED';
  const booked = !!s && RANK[st] >= RANK.AWB_ASSIGNED && st !== 'CANCELLED';
  const moving = !!s && RANK[st] >= RANK.PICKED_UP && st !== 'CANCELLED';
  const ofd = !!s && (st === 'OUT_FOR_DELIVERY' || st === 'UNDELIVERED' || st === 'DELIVERED');
  const delivered = st === 'DELIVERED';
  const returning = st === 'RTO_INITIATED' || st === 'RTO_DELIVERED';
  const stages: TrackingStage[] = [
    { name: 'Order Placed', time: orderCreatedAt.toISOString(), done: true, desc: 'Order confirmed.' },
    {
      name: 'Packed',
      time: booked ? at(s!.pickupScheduledAt ?? s!.lastEventAt) : 'Pending',
      done: booked,
      desc: booked ? `Booked with ${s!.courierName ?? 'courier'}${s!.awb ? ` (AWB ${s!.awb})` : ''}.` : 'Being packed.',
    },
    {
      name: returning ? 'Returning' : 'In Transit',
      time: moving ? at(s!.pickedUpAt ?? s!.lastEventAt) : 'Pending',
      done: moving,
      desc: returning
        ? 'The parcel is being returned to us.'
        : st === 'UNDELIVERED'
          ? 'Delivery attempt failed; the courier will try again.'
          : 'On the way.',
    },
    { name: 'Out for Delivery', time: ofd ? at(s!.lastEventAt) : 'Pending', done: ofd, desc: 'With the delivery agent.' },
    { name: 'Delivered', time: delivered ? at(s!.deliveredAt) : 'Pending', done: delivered, desc: 'Delivered.' },
  ];
  const lastDone = stages.reduce((n, stage, i) => (stage.done ? i + 1 : n), 1);
  return { stages, currentStage: Math.min(5, delivered ? 5 : lastDone + 1) };
}

type Actor = { adminUserId: string | null };

export interface ShippingServiceDeps {
  shipments: ShipmentRepository;
  provider: IShippingProvider & { webhookToken(): string | null };
  orderRepo: IOrderRepository;
  productRepo: IProductRepository;
  settingsRepo: IStoreSettingsRepository;
  /** Late-bound: OrderService also depends on this service. */
  orders: Pick<IOrderService, 'advanceFromCarrier'>;
  auditRepo?: IAuditAndOperationsRepository;
}

export interface ShipmentView {
  enabled: boolean;
  shipment: ShipmentEntity | null;
  history: ShipmentEntity[];
  suggestedPackage: PackageDims;
  /** Items without a shipping weight (the default was used for them). */
  missingWeights: string[];
}

/**
 * Shipping through Shiprocket: pincode checks at checkout, booking parcels
 * from the admin, and courier tracking (webhook plus a polling fallback).
 */
export class ShippingService {
  private readonly pincodeCache = new Map<string, { at: number; value: PincodeCheck }>();
  /** Courier prices by pincode, weight and COD; checkout's quote and the order then agree. */
  private readonly rateCache = new Map<
    string,
    { at: number; value: { rate: number; courierName: string | null; etaDays: number | null } | null }
  >();

  constructor(private readonly deps: ShippingServiceDeps) {}

  isEnabled(): boolean {
    return this.deps.provider.isConfigured();
  }

  // ---------------------------------------------------------------------------
  // Checkout
  // ---------------------------------------------------------------------------

  async checkPincode(pincode: string): Promise<PincodeCheck> {
    const pin = pincode.trim();
    if (!/^[1-9]\d{5}$/.test(pin)) throw new BadRequestError('Enter a valid 6-digit pincode');
    const open: PincodeCheck = { pincode: pin, deliverable: true, codAvailable: true, etaDays: null, checked: false };
    if (!this.isEnabled()) return open;

    const cached = this.pincodeCache.get(pin);
    if (cached && Date.now() - cached.at < DAY_MS) return cached.value;

    let options: CourierOption[];
    try {
      options = await this.deps.provider.serviceability({
        deliveryPincode: pin,
        weightKg: DEFAULT_PACKAGE.weightGrams / 1000,
        cod: false,
      });
    } catch {
      return open; // never block a sale because the courier API is down
    }
    const etas = options.map((o) => o.etaDays).filter((d): d is number => d !== null);
    const value: PincodeCheck = {
      pincode: pin,
      deliverable: options.length > 0,
      codAvailable: options.some((o) => o.codAvailable),
      etaDays: etas.length ? Math.min(...etas) : null,
      checked: true,
    };
    if (this.pincodeCache.size > 5000) this.pincodeCache.clear();
    this.pincodeCache.set(pin, { at: Date.now(), value });
    return value;
  }

  /** Called before an order is placed. Only Indian 6-digit pincodes are checked. */
  async assertDeliverable(address: { postalCode: string; country?: string | null }, paymentMethod: PaymentMethod): Promise<void> {
    const pin = address.postalCode.replace(/\s/g, '');
    const india = !address.country || /^(india|in|bharat)$/i.test(address.country.trim());
    if (!india || !/^[1-9]\d{5}$/.test(pin) || !this.isEnabled()) return;
    const r = await this.checkPincode(pin);
    if (!r.checked) return;
    if (!r.deliverable) {
      throw new BadRequestError(`Sorry, we don't deliver to pincode ${pin} yet.`);
    }
    if (paymentMethod === 'COD' && !r.codAvailable) {
      throw new BadRequestError(`Cash on delivery isn't available for pincode ${pin}. Please pay online.`);
    }
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async getForOrder(orderId: string): Promise<ShipmentView> {
    const order = await this.order(orderId);
    const history = await this.deps.shipments.listByOrder(orderId);
    const { pkg, missing } = await this.suggestPackage(order);
    return {
      enabled: this.isEnabled(),
      shipment: history.find((s) => s.status !== 'CANCELLED') ?? null,
      history,
      suggestedPackage: pkg,
      missingWeights: missing,
    };
  }

  async suggestPackage(order: OrderEntity): Promise<{ pkg: PackageDims; missing: string[] }> {
    const { grams, missing, def, byId } = await this.weigh(order.store, order.items);

    // One unit of one product: use its own box when it has one.
    const units = order.items.reduce((n, i) => n + i.qty, 0);
    const only = order.items.length === 1 && units === 1 ? byId.get(order.items[0].productId) : undefined;
    const box =
      only?.packageLengthCm && only.packageWidthCm && only.packageHeightCm
        ? { lengthCm: only.packageLengthCm, widthCm: only.packageWidthCm, heightCm: only.packageHeightCm }
        : { lengthCm: def.lengthCm, widthCm: def.widthCm, heightCm: def.heightCm };
    return { pkg: { weightGrams: Math.max(1, Math.round(grams)), ...box }, missing };
  }

  /** Parcel weight from each product's shipping weight, or the store's default package for those without one. */
  private async weigh(store: StoreSlug, items: Array<{ productId: string; qty: number; name?: string }>) {
    const settings = await this.deps.settingsRepo.findByStore(store);
    const def = {
      ...DEFAULT_PACKAGE,
      ...(((settings?.shippingConfig as { defaultPackage?: Partial<PackageDims> } | null)?.defaultPackage) ?? {}),
    };
    const products = await this.deps.productRepo.findByIds([...new Set(items.map((i) => i.productId))]);
    const byId = new Map(products.map((p) => [p.id, p]));

    let grams = 0;
    const missing: string[] = [];
    for (const item of items) {
      const product = byId.get(item.productId);
      const w = product?.shippingWeightGrams;
      if (w && w > 0) grams += w * item.qty;
      else {
        grams += def.weightGrams * item.qty;
        missing.push(item.name ?? product?.name ?? item.productId);
      }
    }
    return { grams, missing, def, byId };
  }

  /**
   * What the courier charges to deliver this store's parcel: the price of
   * Shiprocket's recommended courier for the lane (the cheapest when it
   * recommends none), rounded up to whole rupees. COD orders are priced with
   * a COD-capable courier. Null when shipping is off, the courier API is
   * unreachable, or nobody delivers there; checkout then uses the flat fee.
   */
  async courierRate(
    store: StoreSlug,
    items: Array<{ productId: string; qty: number }>,
    address: { postalCode: string; country?: string | null },
    paymentMethod: PaymentMethod,
  ): Promise<{ rate: number; courierName: string | null; etaDays: number | null } | null> {
    const pin = address.postalCode.replace(/\s/g, '');
    const india = !address.country || /^(india|in|bharat)$/i.test(address.country.trim());
    if (!india || !/^[1-9]\d{5}$/.test(pin) || !this.isEnabled() || !items.length) return null;

    const { grams } = await this.weigh(store, items);
    return this.rateFor(pin, grams, paymentMethod === 'COD');
  }

  /** The courier's price for a sample parcel (the store's default package unless a weight is given), for the admin. */
  async previewPrice(
    store: StoreSlug,
    input: { pincode: string; paymentMethod: PaymentMethod; weightGrams?: number },
  ): Promise<{
    enabled: boolean;
    weightGrams: number;
    price: { rate: number; courierName: string | null; etaDays: number | null } | null;
  }> {
    const weightGrams = input.weightGrams ?? (await this.weigh(store, [])).def.weightGrams;
    const enabled = this.isEnabled();
    return {
      enabled,
      weightGrams,
      price: enabled ? await this.rateFor(input.pincode, weightGrams, input.paymentMethod === 'COD') : null,
    };
  }

  private async rateFor(
    pin: string,
    grams: number,
    cod: boolean,
  ): Promise<{ rate: number; courierName: string | null; etaDays: number | null } | null> {
    const key = `${pin}|${Math.max(1, Math.round(grams))}|${cod ? 1 : 0}`;
    const cached = this.rateCache.get(key);
    if (cached && Date.now() - cached.at < RATE_TTL_MS) return cached.value;

    let list: CourierOption[];
    try {
      list = await this.deps.provider.serviceability({ deliveryPincode: pin, weightKg: grams / 1000, cod });
    } catch {
      return null; // never block a sale because the courier API is down
    }
    const usable = (cod ? list.filter((c) => c.codAvailable) : list).filter((c) => c.rate > 0);
    const pick =
      usable.find((c) => c.recommended) ?? [...usable].sort((a, b) => a.rate - b.rate)[0];
    const value = pick ? { rate: Math.ceil(pick.rate), courierName: pick.name, etaDays: pick.etaDays } : null;
    if (this.rateCache.size > 5000) this.rateCache.clear();
    this.rateCache.set(key, { at: Date.now(), value });
    return value;
  }

  /**
   * Books the order with Shiprocket (no courier yet) and returns the couriers
   * that serve it. Calling it again while the booking has no courier returns
   * the same booking.
   */
  async createShipment(
    orderId: string,
    pkgInput: PackageDims | undefined,
    actor: Actor,
  ): Promise<{ view: ShipmentView; couriers: CourierOption[] }> {
    this.requireEnabled();
    const order = await this.order(orderId);
    if (order.orderStatus === 'CANCELLED') throw new ConflictError('This order is cancelled');
    if (order.orderStatus === 'DELIVERED') throw new ConflictError('This order is already delivered');
    if (order.paymentMethod === 'ONLINE' && order.paymentStatus !== 'PAID') {
      throw new ConflictError('This order has not been paid yet; ship it once payment arrives');
    }
    const pin = order.shippingAddress.postalCode.replace(/\s/g, '');
    if (!/^[1-9]\d{5}$/.test(pin)) throw new BadRequestError(`The delivery pincode "${pin}" is not a valid Indian pincode`);

    const active = await this.deps.shipments.findActiveByOrder(orderId);
    if (active) {
      if (active.status !== 'CREATED') {
        throw new ConflictError(`This order already has a shipment (${active.awb ?? active.status.toLowerCase()})`);
      }
      return { view: await this.getForOrder(orderId), couriers: await this.couriersFor(order, active) };
    }

    const pkg = pkgInput ?? (await this.suggestPackage(order)).pkg;
    const previous = (await this.deps.shipments.listByOrder(orderId)).length;
    let shipment: ShipmentEntity;
    try {
      shipment = await this.deps.shipments.create({
        orderId,
        paymentMode: order.paymentMethod,
        codAmount: order.paymentMethod === 'COD' ? order.total : 0,
        weightGrams: pkg.weightGrams,
        lengthCm: pkg.lengthCm,
        widthCm: pkg.widthCm,
        heightCm: pkg.heightCm,
        createdById: actor.adminUserId,
      });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new ConflictError('A shipment is already being created for this order');
      throw err;
    }

    try {
      const booked = await this.deps.provider.createOrder({
        // Shiprocket refuses a repeated order id, so re-shipments get a suffix.
        orderNumber: previous > 0 ? `${order.orderNumber}-R${previous}` : order.orderNumber,
        storeName: (await this.deps.settingsRepo.findByStore(order.store))?.storeName ?? STORE_NAMES[order.store] ?? order.store,
        orderDate: order.createdAt,
        customerName: order.customerName,
        customerEmail: order.customerEmail,
        customerPhone: order.customerPhone,
        address: {
          line1: order.shippingAddress.line1,
          line2: order.shippingAddress.line2 ?? null,
          city: order.shippingAddress.city,
          state: order.shippingAddress.state,
          pincode: pin,
          country: order.shippingAddress.country || 'India',
        },
        items: await this.lineItems(order),
        paymentMethod: order.paymentMethod,
        // Items add up to the total less delivery; with the delivery charge on
        // top this is exactly what a COD courier collects.
        subTotal: Number(Math.max(0, order.total - order.shippingFee).toFixed(2)),
        shippingCharges: Math.min(order.shippingFee, order.total),
        totalDiscount: 0,
        weightKg: pkg.weightGrams / 1000,
        lengthCm: pkg.lengthCm,
        widthCm: pkg.widthCm,
        heightCm: pkg.heightCm,
      });
      shipment = await this.deps.shipments.update(shipment.id, {
        providerOrderId: booked.providerOrderId,
        providerShipmentId: booked.providerShipmentId,
      });
    } catch (err) {
      await this.deps.shipments.delete(shipment.id).catch(() => {});
      throw err;
    }

    await this.audit(actor, 'SHIPMENT_CREATE', orderId, { providerOrderId: shipment.providerOrderId, ...pkg });
    return { view: await this.getForOrder(orderId), couriers: await this.couriersFor(order, shipment) };
  }

  async couriers(orderId: string): Promise<CourierOption[]> {
    this.requireEnabled();
    const order = await this.order(orderId);
    const active = await this.deps.shipments.findActiveByOrder(orderId);
    if (!active) throw new NotFoundError('Create the shipment first');
    return this.couriersFor(order, active);
  }

  private async couriersFor(order: OrderEntity, s: ShipmentEntity): Promise<CourierOption[]> {
    const list = await this.deps.provider.serviceability({
      deliveryPincode: order.shippingAddress.postalCode.replace(/\s/g, ''),
      weightKg: s.weightGrams / 1000,
      cod: order.paymentMethod === 'COD',
      declaredValue: order.total,
    });
    const usable = order.paymentMethod === 'COD' ? list.filter((c) => c.codAvailable) : list;
    return usable.sort((a, b) => Number(b.recommended) - Number(a.recommended) || a.rate - b.rate);
  }

  /**
   * Assigns a courier (null = Shiprocket's choice), requests pickup and the
   * label, and moves the order to PROCESSING with courier and AWB filled in.
   */
  async assignCourier(orderId: string, courierId: number | null, actor: Actor): Promise<ShipmentView & { warnings: string[] }> {
    this.requireEnabled();
    const order = await this.order(orderId);
    let s = await this.deps.shipments.findActiveByOrder(orderId);
    if (!s || !s.providerShipmentId) throw new NotFoundError('Create the shipment first');
    const warnings: string[] = [];

    if (s.status === 'CREATED') {
      const awb = await this.deps.provider.assignAwb(s.providerShipmentId, courierId);
      const moved = await this.deps.shipments.transition(s.id, ['CREATED'], {
        status: 'AWB_ASSIGNED',
        awb: awb.awb,
        courierId: awb.courierId ?? courierId,
        courierName: awb.courierName,
        freightCharge: awb.freightCharge,
        lastEventAt: new Date(),
      });
      if (!moved) throw new ConflictError('The shipment changed while assigning the courier; reload and try again');
      s = (await this.deps.shipments.findById(s.id))!;
    } else if (s.status !== 'AWB_ASSIGNED') {
      throw new ConflictError(`The courier is already booked (${s.status.toLowerCase().replace(/_/g, ' ')})`);
    }

    if (s.status === 'AWB_ASSIGNED') {
      try {
        const pickup = await this.deps.provider.schedulePickup(s.providerShipmentId!);
        await this.deps.shipments.transition(s.id, ['AWB_ASSIGNED'], {
          status: 'PICKUP_SCHEDULED',
          pickupScheduledAt: pickup.scheduledAt ?? new Date(),
        });
      } catch (err) {
        warnings.push(`Pickup not scheduled: ${(err as Error).message}. Use "Book courier" again to retry.`);
      }
    }
    if (!s.labelUrl) {
      try {
        await this.deps.shipments.update(s.id, { labelUrl: await this.deps.provider.label([s.providerShipmentId!]) });
      } catch (err) {
        warnings.push(`Label not ready: ${(err as Error).message}`);
      }
    }

    s = (await this.deps.shipments.findById(s.id))!;
    await this.syncOrder(order, s, 'PROCESSING', `Booked with ${s.courierName ?? 'courier'}, AWB ${s.awb}`);
    await this.audit(actor, 'SHIPMENT_ASSIGN', orderId, { awb: s.awb, courier: s.courierName, freight: s.freightCharge });
    return { ...(await this.getForOrder(orderId)), warnings };
  }

  async cancelShipment(orderId: string, actor: Actor): Promise<ShipmentView> {
    this.requireEnabled();
    const order = await this.order(orderId);
    const s = await this.deps.shipments.findActiveByOrder(orderId);
    if (!s) throw new NotFoundError('This order has no shipment to cancel');
    if (!BEFORE_PICKUP.includes(s.status)) {
      throw new ConflictError(
        'The courier already has this parcel. Ask Shiprocket for a return (RTO) instead; the order updates when it comes back.',
      );
    }
    if (s.providerOrderId) await this.deps.provider.cancel([s.providerOrderId]);
    await runTransaction(async (tx) => {
      await this.deps.shipments.transition(s.id, BEFORE_PICKUP, { status: 'CANCELLED', cancelledAt: new Date() }, tx);
      await this.deps.orders.advanceFromCarrier(
        order.id,
        { courier: null, awb: null, trackingUrl: null, ...this.stages(order, null) },
        tx,
      );
    });
    await this.audit(actor, 'SHIPMENT_CANCEL', orderId, { awb: s.awb });
    return this.getForOrder(orderId);
  }

  async document(orderId: string, kind: 'label' | 'manifest' | 'invoice'): Promise<string> {
    this.requireEnabled();
    const s = await this.deps.shipments.findActiveByOrder(orderId);
    if (!s?.providerShipmentId || !s.providerOrderId) throw new NotFoundError('This order has no shipment');
    if (kind !== 'invoice' && !s.awb) throw new ConflictError('Book a courier first');
    const field = kind === 'label' ? 'labelUrl' : kind === 'manifest' ? 'manifestUrl' : 'invoiceUrl';
    if (s[field]) return s[field]!;
    const url =
      kind === 'label'
        ? await this.deps.provider.label([s.providerShipmentId])
        : kind === 'manifest'
          ? await this.deps.provider.manifest([s.providerShipmentId])
          : await this.deps.provider.invoice([s.providerOrderId]);
    await this.deps.shipments.update(s.id, { [field]: url });
    return url;
  }

  /**
   * Books several orders with the default package and Shiprocket's
   * recommended courier. Returns a result per order and one combined label.
   */
  async bulkShip(
    orderIds: string[],
    actor: Actor,
    scope: StoreSlug[] | null,
  ): Promise<{ results: Array<{ orderId: string; ok: boolean; awb?: string | null; error?: string }>; labelUrl: string | null }> {
    this.requireEnabled();
    const results: Array<{ orderId: string; ok: boolean; awb?: string | null; error?: string }> = [];
    const shipmentIds: string[] = [];
    for (const orderId of [...new Set(orderIds)]) {
      try {
        const order = await this.order(orderId);
        if (scope && !scope.includes(order.store)) throw new AppError('Outside your storefronts', 403, 'FORBIDDEN');
        await this.createShipment(orderId, undefined, actor);
        const view = await this.assignCourier(orderId, null, actor);
        if (view.shipment?.providerShipmentId) shipmentIds.push(view.shipment.providerShipmentId);
        results.push({ orderId, ok: true, awb: view.shipment?.awb ?? null });
      } catch (err) {
        results.push({ orderId, ok: false, error: (err as Error).message });
      }
    }
    let labelUrl: string | null = null;
    if (shipmentIds.length) {
      labelUrl = await this.deps.provider.label(shipmentIds).catch(() => null);
    }
    return { results, labelUrl };
  }

  // ---------------------------------------------------------------------------
  // Order cancellation
  // ---------------------------------------------------------------------------

  /** Throws when the courier already has the parcel. */
  async assertCancellable(orderId: string): Promise<void> {
    const s = await this.deps.shipments.findActiveByOrder(orderId);
    if (s && WITH_COURIER.includes(s.status)) {
      throw new BadRequestError(
        s.status === 'DELIVERED'
          ? 'This order was delivered; process a return or refund instead'
          : 'The courier already has this parcel, so it can no longer be cancelled. Ask for a return (RTO) in Shiprocket instead.',
      );
    }
  }

  /** After an order is cancelled: cancel a booking that is not picked up yet. */
  async onOrderCancelled(orderId: string): Promise<void> {
    const s = await this.deps.shipments.findActiveByOrder(orderId);
    if (!s || !BEFORE_PICKUP.includes(s.status)) return;
    if (s.providerOrderId && this.isEnabled()) {
      try {
        await this.deps.provider.cancel([s.providerOrderId]);
      } catch (err) {
        await this.notify(orderId, 'Cancel the Shiprocket booking', `The order was cancelled but Shiprocket could not cancel booking ${s.awb ?? s.providerOrderId}: ${(err as Error).message}. Cancel it in Shiprocket.`);
      }
    }
    await this.deps.shipments.transition(s.id, BEFORE_PICKUP, { status: 'CANCELLED', cancelledAt: new Date() });
  }

  // ---------------------------------------------------------------------------
  // Tracking
  // ---------------------------------------------------------------------------

  verifyWebhookToken(token: string | undefined): boolean {
    const expected = this.deps.provider.webhookToken();
    if (!expected || !token) return false;
    const a = Buffer.from(expected);
    const b = Buffer.from(token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  /** Shiprocket tracking webhook body. Unknown AWBs are ignored. */
  async handleWebhook(body: Record<string, unknown>): Promise<{ handled: boolean; status?: ShipmentStatus | null }> {
    const awb = typeof body.awb === 'string' || typeof body.awb === 'number' ? String(body.awb) : null;
    if (!awb) return { handled: false };
    const s = await this.deps.shipments.findByAwb(awb);
    if (!s) return { handled: false };

    const scans: TrackingScan[] = [];
    for (const raw of Array.isArray(body.scans) ? (body.scans as Array<Record<string, unknown>>) : []) {
      const occurredAt = parseShiprocketDate(raw.date);
      const rawStatus = String(raw['sr-status-label'] ?? raw.status ?? raw.activity ?? '').trim();
      if (occurredAt && rawStatus) {
        scans.push({
          rawStatus,
          occurredAt,
          location: typeof raw.location === 'string' ? raw.location : null,
          description: typeof raw.activity === 'string' ? raw.activity : null,
        });
      }
    }
    const current = typeof body.current_status === 'string' ? body.current_status : null;
    if (current) {
      scans.push({
        rawStatus: current,
        occurredAt: parseShiprocketDate(body.current_timestamp) ?? scans.at(-1)?.occurredAt ?? new Date(),
        location: null,
        description: null,
      });
    }
    const status = await this.applyScans(s, scans, 'webhook', parseShiprocketDate(body.etd));
    return { handled: true, status };
  }

  /** Re-checks shipments that have had no update for a while. */
  async pollStale(now: Date = new Date()): Promise<number> {
    if (!this.isEnabled()) return 0;
    const stale = await this.deps.shipments.findStale(new Date(now.getTime() - 6 * 3600_000), 50);
    let changed = 0;
    for (const s of stale) {
      try {
        const snap = await this.deps.provider.track(s.awb!);
        const scans = [...snap.scans];
        if (snap.currentStatus) {
          scans.push({ rawStatus: snap.currentStatus, occurredAt: scans.reduce((m, x) => (x.occurredAt > m ? x.occurredAt : m), s.lastEventAt ?? s.createdAt), location: null, description: null });
        }
        const before = s.status;
        const after = await this.applyScans(s, scans, 'poll', snap.etd);
        if (after && after !== before) changed += 1;
      } catch {
        // try again next run
      }
      await this.deps.shipments.update(s.id, { lastPolledAt: now });
    }
    return changed;
  }

  async refreshTracking(orderId: string): Promise<ShipmentView> {
    this.requireEnabled();
    const s = await this.deps.shipments.findActiveByOrder(orderId);
    if (!s?.awb) throw new NotFoundError('This order has no courier booking to track');
    const snap = await this.deps.provider.track(s.awb);
    await this.applyScans(s, snap.scans, 'poll', snap.etd);
    await this.deps.shipments.update(s.id, { lastPolledAt: new Date() });
    return this.getForOrder(orderId);
  }

  /** Stores scans, moves the shipment forward and updates the order. Returns the new status. */
  async applyScans(
    s: ShipmentEntity,
    scans: TrackingScan[],
    source: 'webhook' | 'poll',
    etd: Date | null = null,
  ): Promise<ShipmentStatus> {
    let latest: { status: ShipmentStatus; scan: TrackingScan } | null = null;
    for (const scan of scans.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) {
      const mapped = mapCarrierStatus(scan.rawStatus);
      await this.deps.shipments.addEvent(s.id, {
        status: mapped ?? s.status,
        rawStatus: scan.rawStatus.slice(0, 120),
        location: scan.location?.slice(0, 200) ?? null,
        description: scan.description?.slice(0, 500) ?? null,
        occurredAt: scan.occurredAt,
        source,
      });
      if (mapped) latest = { status: mapped, scan };
    }
    if (etd) await this.deps.shipments.update(s.id, { estimatedDelivery: etd });
    if (!latest) return s.status;
    if (s.lastEventAt && latest.scan.occurredAt < s.lastEventAt && s.status !== 'AWB_ASSIGNED' && s.status !== 'PICKUP_SCHEDULED') {
      return s.status; // an older update arriving late
    }
    const next = latest.status;
    if (!canMove(s.status, next)) {
      if (s.status === next) await this.deps.shipments.update(s.id, { lastEventAt: latest.scan.occurredAt, rawStatus: latest.scan.rawStatus });
      return s.status;
    }

    const at = latest.scan.occurredAt;
    const { rawStatus } = latest.scan;
    // Together, or a failure in between would leave a delivered parcel on an
    // order that never becomes delivered: the next update sees nothing to do.
    const moved = await runTransaction(async (tx) => {
      const changed = await this.deps.shipments.transition(s.id, [s.status], {
        status: next,
        rawStatus: rawStatus.slice(0, 120),
        lastEventAt: at,
        ...(RANK[next] >= RANK.PICKED_UP && next !== 'CANCELLED' && !s.pickedUpAt ? { pickedUpAt: at } : {}),
        ...(next === 'DELIVERED' ? { deliveredAt: at } : {}),
        ...(next === 'CANCELLED' ? { cancelledAt: at } : {}),
      }, tx);
      if (!changed) return null;

      const fresh = (await this.deps.shipments.findById(s.id, tx))!;
      const order = await this.deps.orderRepo.findById(s.orderId, tx);
      if (!order) return { fresh, order: null };

      if (next === 'DELIVERED') {
        await this.syncOrder(order, fresh, 'DELIVERED', `Delivered by ${fresh.courierName ?? 'courier'}`, tx, at);
      } else if (['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'UNDELIVERED'].includes(next)) {
        await this.syncOrder(order, fresh, 'SHIPPED', `${rawStatus} (${fresh.courierName ?? 'courier'})`, tx);
      } else if (next === 'PICKUP_SCHEDULED' || next === 'AWB_ASSIGNED') {
        await this.syncOrder(order, fresh, 'PROCESSING', null, tx);
      } else {
        await this.syncOrder(order, fresh, undefined, null, tx);
      }
      return { fresh, order };
    });
    if (!moved) return (await this.deps.shipments.findById(s.id))?.status ?? s.status;

    const { fresh, order } = moved;
    if (order) {
      const msg: Partial<Record<ShipmentStatus, [string, string]>> = {
        RTO_INITIATED: [`Parcel returning: ${order.orderNumber}`, `The courier is returning ${order.orderNumber} (AWB ${fresh.awb}). When it arrives, check the goods and cancel the order to restock it.`],
        RTO_DELIVERED: [`Parcel returned: ${order.orderNumber}`, `${order.orderNumber} (AWB ${fresh.awb}) is back at the warehouse. Check the goods, then cancel the order to restock and refund it.`],
        LOST: [`Parcel lost or damaged: ${order.orderNumber}`, `The courier reported ${order.orderNumber} (AWB ${fresh.awb}) as "${latest.scan.rawStatus}". Raise a claim in Shiprocket.`],
        CANCELLED: [`Shipment cancelled: ${order.orderNumber}`, `Shiprocket reports the booking for ${order.orderNumber} as cancelled. Book it again if it should still ship.`],
      };
      const m = msg[next];
      if (m) await this.notify(order.id, m[0], m[1], order.store);
    }
    return next;
  }

  // ---------------------------------------------------------------------------

  private stages(order: OrderEntity, s: ShipmentEntity | null) {
    const { stages, currentStage } = trackingStagesFor(order.createdAt, s);
    return { trackingStages: stages, currentStage };
  }

  private async syncOrder(
    order: OrderEntity,
    s: ShipmentEntity,
    orderStatus: 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | undefined,
    note: string | null,
    tx?: PrismaTransactionClient,
    deliveredAt?: Date,
  ): Promise<void> {
    await this.deps.orders.advanceFromCarrier(order.id, {
      orderStatus,
      courier: s.courierName,
      awb: s.awb,
      trackingUrl: trackingUrlFor(s.awb),
      ...this.stages(order, s),
      note,
      deliveredAt,
    }, tx);
  }

  private async lineItems(order: OrderEntity) {
    const products = await this.deps.productRepo.findByIds([...new Set(order.items.map((i) => i.productId))]);
    const sku = new Map(products.map((p) => [p.id, p.sku]));
    // Discounts are folded into unit prices so the items add up to the order total.
    const gross = order.items.reduce((sum, i) => sum + i.price * i.qty, 0);
    const factor = gross > 0 ? Math.max(0, order.total - order.shippingFee) / gross : 1;
    return order.items.map((i) => ({
      name: [i.name, i.size, i.color].filter(Boolean).join(' / '),
      sku: [sku.get(i.productId) ?? i.productId, i.size, i.color].filter(Boolean).join('-'),
      units: i.qty,
      sellingPrice: Number((i.price * factor).toFixed(2)),
    }));
  }

  private async order(id: string): Promise<OrderEntity> {
    const order = await this.deps.orderRepo.findById(id);
    if (!order) throw new NotFoundError('Order not found');
    return order;
  }

  private requireEnabled(): void {
    if (!this.isEnabled()) {
      throw new ServiceUnavailableError(
        'Shiprocket is not configured. Set the SHIPROCKET_* variables, or enter the courier and AWB by hand.',
      );
    }
  }

  private async notify(orderId: string, title: string, message: string, store: StoreSlug | null = null) {
    if (!this.deps.auditRepo) return;
    await this.deps.auditRepo
      .createNotification({ store, type: 'ORDER', title, message, link: `/admin/orders/${orderId}` })
      .catch(() => {});
  }

  private async audit(actor: Actor, action: string, orderId: string, details: Record<string, unknown>) {
    if (!this.deps.auditRepo) return;
    await this.deps.auditRepo
      .recordAuditLog({ adminUserId: actor.adminUserId, action, resource: 'order', resourceId: orderId, details })
      .catch(() => {});
  }
}
