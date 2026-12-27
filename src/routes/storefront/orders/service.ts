import crypto from 'crypto';

import type { IAuditAndOperationsRepository } from '../../../domain/repositories/IAuditRepository';
import type { ICartRepository } from '../../../domain/repositories/ICartRepository';
import type { ICouponRepository } from '../../../domain/repositories/ICouponRepository';
import type { IMarketingRepository } from '../../../domain/repositories/IMarketingRepository';
import type { IOrderRepository } from '../../../domain/repositories/IOrderRepository';
import type { IPaymentRepository } from '../../../domain/repositories/IPaymentRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type { IRefundRepository } from '../../../domain/repositories/IRefundRepository';
import type { IStoreSettingsRepository } from '../../../domain/repositories/IStoreSettingsRepository';
import type { IInventoryService } from '../../../domain/services/IInventoryService';
import type {
  AdminOrderListInput,
  IOrderService,
  OrderActor,
  PlaceOrderInput,
  PlaceOrderItemInput,
  ShippingQuoteInput,
  ShippingQuoteResult,
  UpdateOrderStatusInput,
} from '../../../domain/services/IOrderService';
import type {
  PaginatedResult,
  ProductEntity,
  StoreSlug,
} from '../../../domain/types/catalog';
import type { CouponEntity } from '../../../domain/types/marketing';
import type {
  AdminOrderDetail,
  AwaitingPaymentInfo,
  CheckoutResult,
  OrderEntity,
  OrderEventActor,
  OrderTrackingInfo,
  PaymentMethod,
  PaymentStatus,
  TrackingStage,
} from '../../../domain/types/order';
import {
  allocateDiscount,
  assertCouponCustomerLimit,
  assertCouponMinOrder,
  assertCouponUsable,
  computeCouponDiscount,
  couponAppliesToStore,
} from '../../../utils/coupon';
import { deliveryPriceMode } from '../../../utils/deliveryPricing';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PriceChangedError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../../../utils/errors';
import { offerFor, salePrice } from '../../../utils/salePricing';
import {
  type PrismaTransactionClient,
  runTransaction,
} from '../../../utils/transaction';
import type { AttributableOrder } from '../../admin/affiliate/service';
import type { OrderEmailKind } from '../../../services/email/shopTemplates';
import { restockedQtyByItem, restockOrderItem } from './restock';

/** The affiliate hooks checkout and the order lifecycle call, in their transaction. */
export interface OrderAffiliateHooks {
  assertCouponUsable(couponId: string, tx: PrismaTransactionClient): Promise<void>;
  attributeOrders(
    orders: AttributableOrder[],
    ctx: { customerEmail: string; referral?: PlaceOrderInput['affiliate'] },
    tx: PrismaTransactionClient,
  ): Promise<void>;
  onOrderCancelled(orderId: string, reason: string, tx: PrismaTransactionClient): Promise<void>;
  onOrderDelivered(orderId: string, deliveredAt: Date, tx: PrismaTransactionClient): Promise<void>;
}

const STORE_LABELS: Record<StoreSlug, string> = {
  'd-zone': 'D-Zone',
  'dream-moto': 'Dream Moto',
  'dream-decore': 'Decore Dreams',
};

/**
 * Used only when a storefront has no StoreSettings row yet: no fixed delivery
 * fee, so the courier's price is charged.
 */
const DEFAULT_SHIPPING: Record<
  StoreSlug,
  { freeShippingThreshold: number; standardShippingFee: number }
> = {
  'd-zone': { freeShippingThreshold: 999, standardShippingFee: 0 },
  'dream-moto': { freeShippingThreshold: 999, standardShippingFee: 0 },
  'dream-decore': { freeShippingThreshold: 2499, standardShippingFee: 0 },
};

/** Charged when the store has no fixed fee and no courier price could be had. */
const FALLBACK_SHIPPING_FEE: Record<StoreSlug, number> = {
  'd-zone': 99,
  'dream-moto': 99,
  'dream-decore': 199,
};

const CUSTOMER_CANCELLABLE = ['PENDING', 'CONFIRMED', 'PROCESSING'];

/** Payment states that only the refund flow may set or leave. */
const REFUND_PAYMENT_STATES: PaymentStatus[] = ['REFUNDED', 'PARTIALLY_REFUNDED'];
const PAID_STATES: PaymentStatus[] = ['PAID', 'PARTIALLY_REFUNDED'];

interface ResolvedLine {
  product: ProductEntity;
  variantId: string | null;
  size: string | null;
  color: string | null;
  unitPrice: number;
  qty: number;
}

/** Emails to the customer; both return without throwing. */
export interface OrderMailHooks {
  order(orderId: string, kind: OrderEmailKind): Promise<void>;
}

/** Order statuses in the order they happen. An order never goes back. */
const STATUS_RANK: Record<string, number> = { PENDING: 0, CONFIRMED: 1, PROCESSING: 2, SHIPPED: 3, DELIVERED: 4 };

export interface OrderServiceDeps {
  /** Sale prices, the same ones the storefronts show. */
  marketingRepo: Pick<IMarketingRepository, 'findSaleOffers'>;
  orderRepo: IOrderRepository;
  productRepo: IProductRepository;
  couponRepo: ICouponRepository;
  storeSettingsRepo: IStoreSettingsRepository;
  inventoryService: IInventoryService;
  refundRepo: IRefundRepository;
  cartRepo?: ICartRepository;
  auditRepo?: IAuditAndOperationsRepository;
  affiliate?: OrderAffiliateHooks;
  shipping?: OrderShippingHooks;
  /** Why an unpaid checkout's last payment attempt failed, for the customer's order views. */
  paymentRepo?: Pick<IPaymentRepository, 'lastFailureByCheckout'>;
  mailer?: OrderMailHooks;
  /** Whether a payment gateway is set up. Without one, ONLINE orders could never be paid. */
  onlinePaymentsEnabled?: () => boolean;
  /** Minutes an ONLINE order waits for payment before it is cancelled. */
  paymentWindowMinutes?: number;
}

export interface CourierRate {
  /** Whole rupees. */
  rate: number;
  courierName: string | null;
  etaDays: number | null;
}

/** What checkout and cancellation need from shipping (ShippingService). */
export interface OrderShippingHooks {
  assertDeliverable(
    address: { postalCode: string; country?: string | null },
    paymentMethod: 'COD' | 'ONLINE',
  ): Promise<void>;
  /**
   * The courier's price for one store's parcel to this address; null when
   * there is none (courier service off or unreachable, or no courier serves it).
   */
  courierRate?(
    store: StoreSlug,
    items: Array<{ productId: string; qty: number }>,
    address: { postalCode: string; country?: string | null },
    paymentMethod: PaymentMethod,
  ): Promise<CourierRate | null>;
  assertCancellable(orderId: string): Promise<void>;
  onOrderCancelled(orderId: string): Promise<void>;
}

const round2 = (n: number) => Number(n.toFixed(2));

export class OrderService implements IOrderService {
  private readonly marketingRepo: OrderServiceDeps['marketingRepo'];
  private readonly orderRepo: IOrderRepository;
  private readonly productRepo: IProductRepository;
  private readonly couponRepo: ICouponRepository;
  private readonly storeSettingsRepo: IStoreSettingsRepository;
  private readonly inventoryService: IInventoryService;
  private readonly refundRepo: IRefundRepository;
  private readonly cartRepo?: ICartRepository;
  private readonly auditRepo?: IAuditAndOperationsRepository;
  private readonly affiliate?: OrderAffiliateHooks;
  private readonly shipping?: OrderShippingHooks;
  private readonly paymentRepo?: Pick<IPaymentRepository, 'lastFailureByCheckout'>;
  private readonly paymentWindowMinutes: number;
  private readonly mailer?: OrderMailHooks;
  private readonly onlinePaymentsEnabled: () => boolean;

  constructor(deps: OrderServiceDeps) {
    this.marketingRepo = deps.marketingRepo;
    this.orderRepo = deps.orderRepo;
    this.productRepo = deps.productRepo;
    this.couponRepo = deps.couponRepo;
    this.storeSettingsRepo = deps.storeSettingsRepo;
    this.inventoryService = deps.inventoryService;
    this.refundRepo = deps.refundRepo;
    this.cartRepo = deps.cartRepo;
    this.auditRepo = deps.auditRepo;
    this.affiliate = deps.affiliate;
    this.shipping = deps.shipping;
    this.paymentRepo = deps.paymentRepo;
    this.mailer = deps.mailer;
    this.onlinePaymentsEnabled = deps.onlinePaymentsEnabled ?? (() => true);
    this.paymentWindowMinutes = deps.paymentWindowMinutes ?? 60;
  }

  async placeOrder(
    userId: string | null,
    input: PlaceOrderInput,
    guestCartId: string | null = null,
  ): Promise<CheckoutResult> {
    if (!input.items.length) {
      throw new BadRequestError('Cart is empty');
    }
    if (!userId) throw new UnauthorizedError('Please sign in to place an order');
    if (input.paymentMethod === 'ONLINE' && !this.onlinePaymentsEnabled()) {
      throw new ServiceUnavailableError(
        'Online payment is not available right now. Please choose Cash on Delivery.',
      );
    }
    if (this.shipping) {
      await this.shipping.assertDeliverable(input.shippingAddress, input.paymentMethod);
    }
    // Courier prices are fetched before the transaction: no network calls while it holds locks.
    const courierRates = await this.courierRatesFor(
      await this.resolveLines(input.items, input.originStore),
      input.shippingAddress,
      input.paymentMethod,
    );

    const createdOrders = await runTransaction(async (tx) => {
      // 1. Resolve every line: product, variant, price and originating store.
      const groupedByStore = await this.resolveLines(input.items, input.originStore, tx);

      const groups = Array.from(groupedByStore.entries()).map(
        ([store, lines]) => ({
          store,
          lines,
          subtotal: round2(
            lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0),
          ),
          discount: 0,
        }),
      );

      const subtotal = round2(groups.reduce((sum, g) => sum + g.subtotal, 0));
      if (input.expectedSubtotal !== undefined && subtotal > input.expectedSubtotal + 0.01) {
        throw new PriceChangedError(subtotal);
      }

      // 2. Coupon: validated and applied server-side, usage claimed atomically.
      const coupon = await this.applyCoupon(
        input.couponCode,
        groups,
        { userId, email: input.customerEmail },
        tx,
      );

      // 3. Create one order per storefront, then take stock for its lines.
      const checkoutId = `CHK-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
      const orders: OrderEntity[] = [];
      const attributable: AttributableOrder[] = [];

      for (const group of groups) {
        const couponApplied =
          coupon !== null && couponAppliesToStore(coupon, group.store);
        // Free-shipping threshold is evaluated on the pre-discount subtotal.
        const shippingFee = await this.computeShippingFee(
          group.store,
          group.subtotal,
          courierRates.get(group.store)?.rate ?? null,
        );
        const total = round2(group.subtotal - group.discount + shippingFee);
        const orderNumber = await this.orderRepo.nextOrderNumber(group.store, tx);

        const order = await this.orderRepo.create(
          {
            checkoutId,
            orderNumber,
            store: group.store,
            userId,
            customerName: input.customerName,
            customerEmail: input.customerEmail,
            customerPhone: input.customerPhone,
            shippingAddress: input.shippingAddress,
            subtotal: group.subtotal,
            discount: group.discount,
            couponCode: couponApplied ? coupon.code : null,
            couponId: couponApplied ? coupon.id : null,
            shippingFee,
            total,
            paymentMethod: input.paymentMethod,
            // ONLINE orders wait (PENDING) until the gateway confirms payment;
            // the payment then confirms them. COD is confirmed straight away.
            paymentStatus: 'PENDING',
            orderStatus: input.paymentMethod === 'ONLINE' ? 'PENDING' : 'CONFIRMED',
            items: group.lines.map((l) => ({
              productId: l.product.id,
              name: l.product.name,
              size: l.size,
              color: l.color,
              price: l.unitPrice,
              qty: l.qty,
              image: l.product.image,
            })),
          },
          tx,
        );

        for (const line of group.lines) {
          await this.inventoryService.deduct(
            {
              productId: line.product.id,
              variantId: line.variantId,
              qty: line.qty,
              productName: line.product.name,
            },
            { reason: 'ORDER', store: group.store, orderId: order.id },
            tx,
          );
        }

        await this.orderRepo.addStatusEvent(
          {
            orderId: order.id,
            fromStatus: null,
            toStatus: order.orderStatus,
            actor: 'CUSTOMER',
            note: order.orderStatus === 'PENDING' ? 'Order placed, awaiting payment' : 'Order placed',
          },
          tx,
        );

        if (couponApplied) {
          await this.couponRepo.createRedemption(
            {
              couponId: coupon.id,
              orderId: order.id,
              checkoutId,
              userId,
              email: input.customerEmail,
              discount: group.discount,
            },
            tx,
          );
        }

        orders.push(order);
        attributable.push({
          id: order.id,
          store: group.store,
          subtotal: group.subtotal,
          discount: group.discount,
          total,
          couponId: couponApplied ? coupon.id : null,
        });
      }

      if (this.affiliate) {
        await this.affiliate.attributeOrders(
          attributable,
          { customerEmail: input.customerEmail, referral: input.affiliate },
          tx,
        );
      }

      if (this.cartRepo && (userId || guestCartId)) {
        const cartId = await this.cartRepo.findCartId(
          { userId, guestId: guestCartId },
          tx,
        );
        if (cartId) {
          // Other storefronts' carts are left alone.
          await this.cartRepo.clearCart(cartId, input.originStore, tx);
        }
      }

      return orders;
    });

    const grandTotal = round2(
      createdOrders.reduce((sum, o) => sum + o.total, 0),
    );

    for (const order of createdOrders) {
      if (order.orderStatus === 'CONFIRMED') await this.mailer?.order(order.id, 'confirmed');
    }
    if (this.auditRepo) {
      // Orders awaiting payment are announced when the payment confirms them.
      for (const order of createdOrders.filter((o) => o.orderStatus === 'CONFIRMED')) {
        await this.auditRepo
          .createNotification({
            store: order.store,
            type: 'ORDER',
            title: `New Order ${order.orderNumber}`,
            message: `${order.customerName} placed an order worth ₹${order.total}`,
            link: `/admin/orders/${order.id}`,
          })
          .catch(() => {});
      }
    }

    return {
      checkoutId: createdOrders[0].checkoutId!,
      grandTotal,
      orders: await this.withPaymentInfo(createdOrders),
    };
  }

  /** True for an ONLINE order still waiting for its payment. */
  private awaitsPayment(o: Pick<OrderEntity, 'paymentMethod' | 'paymentStatus' | 'orderStatus'>): boolean {
    return o.paymentMethod === 'ONLINE' && o.paymentStatus === 'PENDING' && o.orderStatus !== 'CANCELLED';
  }

  private payBy(createdAt: Date): Date {
    return new Date(createdAt.getTime() + this.paymentWindowMinutes * 60_000);
  }

  /** Adds the pay-by time and the last failed attempt's reason to orders awaiting payment. */
  private async withPaymentInfo(orders: OrderEntity[]): Promise<OrderEntity[]> {
    const waiting = orders.filter((o) => this.awaitsPayment(o));
    const failures =
      waiting.length && this.paymentRepo
        ? await this.paymentRepo.lastFailureByCheckout([
            ...new Set(waiting.map((o) => o.checkoutId).filter((id): id is string => !!id)),
          ])
        : new Map<string, string>();
    return orders.map((o) => {
      const awaitingPayment: AwaitingPaymentInfo | null = this.awaitsPayment(o)
        ? { payBy: this.payBy(o.createdAt), lastError: (o.checkoutId && failures.get(o.checkoutId)) || null }
        : null;
      return { ...o, awaitingPayment };
    });
  }

  async getMyOrders(
    userId: string,
    store?: StoreSlug,
  ): Promise<OrderEntity[]> {
    return this.withPaymentInfo(await this.orderRepo.findByUser(userId, store));
  }

  async getMyOrderById(userId: string, orderId: string): Promise<OrderEntity> {
    const order = await this.orderRepo.findById(orderId);
    if (!order) {
      throw new NotFoundError('Order not found');
    }
    if (order.userId !== userId) {
      throw new ForbiddenError('You do not have access to this order');
    }
    return (await this.withPaymentInfo([order]))[0];
  }

  async trackByOrderNumber(orderNumber: string): Promise<OrderTrackingInfo> {
    const order = await this.orderRepo.findByOrderNumber(orderNumber);
    if (!order) {
      throw new NotFoundError(`Order ${orderNumber} not found`);
    }
    // No failure reason or checkout id here: anyone with an order number can look it up.
    return {
      ...order,
      awaitingPayment: this.awaitsPayment(order) ? { payBy: this.payBy(order.createdAt), lastError: null } : null,
    };
  }

  async cancelMyOrder(
    userId: string,
    orderId: string,
    reason?: string,
  ): Promise<OrderEntity> {
    const order = await this.orderRepo.findByIdAndUser(orderId, userId);
    if (!order) {
      throw new NotFoundError('Order not found');
    }

    if (!CUSTOMER_CANCELLABLE.includes(order.orderStatus)) {
      throw new BadRequestError(
        `Cannot cancel order in ${order.orderStatus} status`,
      );
    }

    if (this.shipping) await this.shipping.assertCancellable(order.id);
    const cancelled = await runTransaction(async (tx) => {
      // The order may have shipped since it was read above.
      const current = await this.orderRepo.lockById(order.id, tx);
      if (!current) throw new NotFoundError('Order not found');
      if (
        current.orderStatus !== 'CANCELLED' &&
        !CUSTOMER_CANCELLABLE.includes(current.orderStatus)
      ) {
        throw new BadRequestError(
          `Cannot cancel order in ${current.orderStatus} status`,
        );
      }
      return this.cancelWithRestock(
        current,
        {
          reason: reason?.trim() || 'Cancelled by customer',
          actor: 'CUSTOMER',
          adminUserId: null,
        },
        tx,
      );
    });
    await this.afterCancel(order.id);
    await this.mailer?.order(order.id, 'cancelled');
    return cancelled;
  }

  async listAdminOrders(
    input: AdminOrderListInput,
  ): Promise<PaginatedResult<OrderEntity>> {
    return this.orderRepo.findAdminMany({
      store: input.store,
      orderStatus: input.orderStatus,
      paymentStatus: input.paymentStatus,
      search: input.search,
      page: input.page ?? 1,
      limit: input.limit ?? 20,
    });
  }

  async getAdminOrderDetail(id: string): Promise<AdminOrderDetail> {
    const order = await this.orderRepo.findAdminDetailById(id);
    if (!order) {
      throw new NotFoundError('Order not found');
    }
    return order;
  }

  async updateOrderStatus(
    id: string,
    input: UpdateOrderStatusInput,
    actor: OrderActor,
  ): Promise<OrderEntity> {
    if (input.orderStatus === 'CANCELLED' && this.shipping) {
      const before = await this.orderRepo.findById(id);
      if (before && !['CANCELLED', 'DELIVERED'].includes(before.orderStatus)) {
        await this.shipping.assertCancellable(id);
      }
    }

    const { order, cancelled, from } = await runTransaction((tx) =>
      this.changeStatus(id, input, actor, tx),
    );
    if (cancelled) await this.afterCancel(id);
    if (order.orderStatus !== from) await this.mailStatus(id, order.orderStatus);
    return order;
  }

  /**
   * Checks and applies an admin's change on the locked row, so a customer
   * cancelling (or paying) at the same moment cannot be overwritten.
   */
  private async changeStatus(
    id: string,
    input: UpdateOrderStatusInput,
    actor: OrderActor,
    tx: PrismaTransactionClient,
  ): Promise<{ order: OrderEntity; cancelled: boolean; from: string }> {
    const existing = await this.orderRepo.lockById(id, tx);
    if (!existing) {
      throw new NotFoundError('Order not found');
    }

    const { cancelReason, ...tracking } = input;

    // An ONLINE order awaiting payment moves forward only once it is paid.
    if (existing.paymentMethod === 'ONLINE' && existing.orderStatus === 'PENDING') {
      const paid = PAID_STATES.includes(tracking.paymentStatus ?? existing.paymentStatus);
      const forward = tracking.orderStatus !== undefined && tracking.orderStatus !== 'PENDING' && tracking.orderStatus !== 'CANCELLED';
      if (forward && !paid) {
        throw new BadRequestError(
          'This order is waiting for its online payment. It can move forward once it is paid, or be cancelled.',
        );
      }
      // Marking it paid (payment confirmed outside the gateway) confirms it.
      if (paid && tracking.orderStatus === undefined) tracking.orderStatus = 'CONFIRMED';
    }
    const nextStatus = tracking.orderStatus;

    if (
      tracking.paymentStatus !== undefined &&
      tracking.paymentStatus !== existing.paymentStatus &&
      (REFUND_PAYMENT_STATES.includes(tracking.paymentStatus) ||
        REFUND_PAYMENT_STATES.includes(existing.paymentStatus))
    ) {
      throw new BadRequestError(
        'Refunded payment states are set by processing a refund, not by editing the order',
      );
    }

    if (
      existing.orderStatus === 'CANCELLED' &&
      nextStatus !== undefined &&
      nextStatus !== 'CANCELLED'
    ) {
      // Reopening would resell goods whose stock was already returned.
      throw new BadRequestError('Cancelled orders cannot be reopened');
    }

    if (nextStatus === 'CANCELLED' && existing.orderStatus !== 'CANCELLED') {
      if (existing.orderStatus === 'DELIVERED') {
        throw new BadRequestError(
          'Delivered orders cannot be cancelled; process a return/refund instead',
        );
      }

      const cancelled = await this.cancelWithRestock(
        existing,
        {
          reason: cancelReason?.trim() || 'Cancelled by admin',
          actor: 'ADMIN',
          adminUserId: actor.adminUserId,
          paymentStatus: tracking.paymentStatus,
        },
        tx,
      );

      const { orderStatus: _s, paymentStatus: _p, ...rest } = tracking;
      const hasOtherFields = Object.values(rest).some((v) => v !== undefined);
      return {
        order: hasOtherFields
          ? await this.orderRepo.updateStatus(id, rest, tx)
          : cancelled,
        cancelled: true,
        from: existing.orderStatus,
      };
    }

    if (
      nextStatus !== undefined &&
      nextStatus !== 'CANCELLED' &&
      STATUS_RANK[nextStatus] < (STATUS_RANK[existing.orderStatus] ?? 0)
    ) {
      throw new BadRequestError(
        `This order is already ${existing.orderStatus.toLowerCase()} and cannot go back to ${nextStatus.toLowerCase()}`,
      );
    }

    const updated = await this.orderRepo.updateStatus(id, tracking, tx);
    if (
      nextStatus === 'DELIVERED' &&
      existing.orderStatus !== 'DELIVERED' &&
      this.affiliate
    ) {
      // The commission's return window starts at delivery.
      await this.affiliate.onOrderDelivered(id, new Date(), tx);
    }
    if (nextStatus !== undefined && nextStatus !== existing.orderStatus) {
      await this.orderRepo.addStatusEvent(
        {
          orderId: id,
          fromStatus: existing.orderStatus,
          toStatus: nextStatus,
          actor: 'ADMIN',
          adminUserId: actor.adminUserId,
        },
        tx,
      );
    }
    return { order: updated, cancelled: false, from: existing.orderStatus };
  }

  /** For a change inside someone else's transaction: sent only if it was kept. */
  private mailAfterCommit(orderId: string, status: string): void {
    if (!this.mailer) return;
    setTimeout(() => {
      this.orderRepo
        .findById(orderId)
        .then((o) => (o?.orderStatus === status ? this.mailStatus(orderId, status) : undefined))
        .catch(() => {});
    }, 5000).unref();
  }

  private async mailStatus(orderId: string, status: string): Promise<void> {
    const kind = (
      { CONFIRMED: 'confirmed', SHIPPED: 'shipped', DELIVERED: 'delivered', CANCELLED: 'cancelled' } as const
    )[status as 'CONFIRMED'];
    if (kind) await this.mailer?.order(orderId, kind);
  }

  /** Cancels a courier booking that has not been picked up (best effort). */
  private async afterCancel(orderId: string): Promise<void> {
    if (!this.shipping) return;
    await this.shipping.onOrderCancelled(orderId).catch(() => {});
  }

  /**
   * Cancels an ONLINE order whose payment window ran out and returns its
   * stock. False when it was paid, cancelled or changed in the meantime.
   */
  async expireUnpaidOrder(orderId: string, reason: string): Promise<boolean> {
    const expired = await runTransaction(async (tx) => {
      const order = await this.orderRepo.lockById(orderId, tx);
      if (
        !order ||
        order.paymentMethod !== 'ONLINE' ||
        order.paymentStatus !== 'PENDING' ||
        order.orderStatus === 'CANCELLED'
      ) {
        return false;
      }
      await this.cancelWithRestock(order, { reason, actor: 'SYSTEM', adminUserId: null }, tx);
      // Never paid: the customer gets the coupon use back.
      await this.couponRepo.releaseRedemption(order.id, tx);
      return true;
    });
    if (expired) await this.mailer?.order(orderId, 'cancelled');
    return expired;
  }

  /**
   * Applies a courier update. Moves the order forward only (never back, never
   * out of CANCELLED); delivery starts the commission window and settles COD.
   */
  async advanceFromCarrier(
    orderId: string,
    input: {
      orderStatus?: 'PROCESSING' | 'SHIPPED' | 'DELIVERED';
      courier?: string | null;
      awb?: string | null;
      trackingUrl?: string | null;
      currentStage?: number;
      trackingStages?: TrackingStage[] | null;
      note?: string | null;
      deliveredAt?: Date;
    },
    outerTx?: PrismaTransactionClient,
  ): Promise<OrderEntity | null> {
    let moved: string | null = null;
    const apply = async (tx: PrismaTransactionClient): Promise<OrderEntity | null> => {
      const order = await this.orderRepo.lockById(orderId, tx);
      if (!order || order.orderStatus === 'CANCELLED') return null;

      const next =
        input.orderStatus && STATUS_RANK[input.orderStatus] > (STATUS_RANK[order.orderStatus] ?? 0)
          ? input.orderStatus
          : undefined;
      const updated = await this.orderRepo.updateStatus(
        orderId,
        {
          orderStatus: next,
          courier: input.courier,
          awb: input.awb,
          trackingUrl: input.trackingUrl,
          currentStage: input.currentStage,
          trackingStages: input.trackingStages,
        },
        tx,
      );
      if (!next) return updated;
      moved = next;

      if (next === 'DELIVERED') {
        if (this.affiliate) {
          await this.affiliate.onOrderDelivered(orderId, input.deliveredAt ?? new Date(), tx);
        }
        if (order.paymentMethod === 'COD') {
          await this.orderRepo.setPaymentStatus(orderId, ['PENDING'], 'PAID', tx);
        }
      }
      await this.orderRepo.addStatusEvent(
        {
          orderId,
          fromStatus: order.orderStatus,
          toStatus: next,
          actor: 'SYSTEM',
          adminUserId: null,
          note: input.note ?? null,
        },
        tx,
      );
      return (await this.orderRepo.findById(orderId, tx)) ?? updated;
    };
    // Inside the caller's transaction the email waits until that has committed.
    if (outerTx) {
      const result = await apply(outerTx);
      if (moved) this.mailAfterCommit(orderId, moved);
      return result;
    }
    const result = await runTransaction(apply);
    if (moved) await this.mailStatus(orderId, moved);
    return result;
  }

  /**
   * Decides which storefront an order line belongs to. When the client names a
   * storefront, the product must actually be sold there; there is no silent
   * fallback to another brand. Legacy clients that send no origin get the
   * first storefront where the product is sellable.
   */
  private async resolveOriginStore(
    product: ProductEntity,
    requested: StoreSlug | undefined,
    tx?: PrismaTransactionClient,
  ): Promise<StoreSlug> {
    if (requested) {
      const ok = await this.productRepo.isPurchasableInStore(
        product.id,
        requested,
        tx,
      );
      if (!ok) {
        throw new BadRequestError(
          `${product.name} is not available on ${STORE_LABELS[requested]}`,
        );
      }
      return requested;
    }

    for (const store of product.stores) {
      if (await this.productRepo.isPurchasableInStore(product.id, store, tx)) {
        return store;
      }
    }
    throw new BadRequestError(
      `${product.name} is not available on any storefront`,
    );
  }

  /**
   * Validates the coupon against the storefronts it applies to, writes each
   * group's share of the discount into `groups`, and claims one use.
   */
  private async applyCoupon(
    rawCode: string | null | undefined,
    groups: Array<{ store: StoreSlug; subtotal: number; discount: number }>,
    customer: { userId: string; email: string },
    tx: PrismaTransactionClient,
  ): Promise<CouponEntity | null> {
    const code = rawCode?.trim();
    if (!code) return null;

    const coupon = await this.couponRepo.findByCode(code, tx);
    assertCouponUsable(coupon);
    if (this.affiliate) await this.affiliate.assertCouponUsable(coupon.id, tx);

    const eligible = groups.filter((g) =>
      couponAppliesToStore(coupon, g.store),
    );
    if (eligible.length === 0) {
      throw new BadRequestError('Coupon is not valid for this store');
    }

    const eligibleSubtotal = round2(
      eligible.reduce((sum, g) => sum + g.subtotal, 0),
    );
    assertCouponMinOrder(coupon, eligibleSubtotal);

    const totalDiscount = computeCouponDiscount(coupon, eligibleSubtotal);
    const shares = allocateDiscount(
      totalDiscount,
      eligible.map((g) => g.subtotal),
    );
    eligible.forEach((g, i) => {
      g.discount = shares[i];
    });

    // Claiming a use locks the coupon row, so two checkouts by the same
    // customer are counted one after the other.
    if (!(await this.couponRepo.consumeUsage(coupon.id, tx))) {
      throw new BadRequestError('Coupon usage limit reached');
    }
    if (coupon.perCustomerLimit !== null) {
      assertCouponCustomerLimit(
        coupon,
        await this.couponRepo.countCustomerUses(coupon.id, customer, tx),
      );
    }
    return coupon;
  }

  /**
   * Free at or above the store's threshold. Otherwise what the admin chose for
   * the store: their own delivery fee, or the courier's price for the parcel.
   * When there is no courier price, the store's fee is charged, or a fallback
   * when it has none. A threshold of 0 (or less) turns free delivery off:
   * every order pays.
   */
  private async computeShippingFee(
    store: StoreSlug,
    subtotal: number,
    courierRate: number | null,
  ): Promise<number> {
    const settings = await this.shippingSettings(store);
    const { freeShippingThreshold, standardShippingFee } = settings;
    if (freeShippingThreshold > 0 && subtotal >= freeShippingThreshold) return 0;
    if (deliveryPriceMode(settings) === 'manual') return standardShippingFee;
    return courierRate ?? (standardShippingFee > 0 ? standardShippingFee : FALLBACK_SHIPPING_FEE[store]);
  }

  private async shippingSettings(
    store: StoreSlug,
  ): Promise<{
    freeShippingThreshold: number;
    standardShippingFee: number;
    shippingConfig?: Record<string, unknown> | null;
  }> {
    const settings = await this.storeSettingsRepo.findByStore(store);
    return settings ?? DEFAULT_SHIPPING[store];
  }

  /**
   * Resolves every line to its product, variant, unit price and originating
   * store, grouped by store. Throws when a product or variant can't be sold.
   */
  private async resolveLines(
    items: PlaceOrderItemInput[],
    originStore: StoreSlug | undefined,
    tx?: PrismaTransactionClient,
  ): Promise<Map<StoreSlug, ResolvedLine[]>> {
    const groupedByStore = new Map<StoreSlug, ResolvedLine[]>();
    const offers = await this.marketingRepo.findSaleOffers(undefined, tx);
    for (const item of items) {
      const product = await this.productRepo.findById(item.productId, tx);
      if (!product || product.status !== 'Active') {
        throw new BadRequestError(`Product unavailable: ${item.productId}`);
      }

      const store = await this.resolveOriginStore(
        product,
        item.originStore ?? originStore,
        tx,
      );

      let unitPrice = product.price;
      let variantId: string | null = null;
      let size = item.size ?? null;
      let color = item.color ?? null;
      const variants = product.variants ?? [];

      if (variants.length > 0) {
        // One must be chosen when there is a choice: sizes differ in price and stock.
        const needs = (key: 'size' | 'color', value: string | null) =>
          value === null &&
          new Set(
            variants
              .filter((v) => key === 'size' || size === null || v.size === size)
              .map((v) => v[key]),
          ).size > 1;
        if (needs('size', size)) throw new BadRequestError(`Choose a size for ${product.name}`);
        if (needs('color', color)) throw new BadRequestError(`Choose a colour for ${product.name}`);
        const variant = variants.find(
          (v) =>
            (size === null || v.size === size) &&
            (color === null || v.color === color),
        );
        if (!variant) {
          throw new BadRequestError(
            `Requested variant not found for ${product.name}`,
          );
        }
        variantId = variant.id;
        if (variant.price !== null) unitPrice = variant.price;
        size = variant.size;
        color = variant.color;
      }

      unitPrice = salePrice(unitPrice, product.price, offerFor(offers, store, product.id));

      const lines = groupedByStore.get(store) ?? [];
      lines.push({ product, variantId, size, color, unitPrice, qty: item.qty });
      groupedByStore.set(store, lines);
    }
    return groupedByStore;
  }

  /** The courier's price for each store's parcel; a store is missing when there is none. */
  private async courierRatesFor(
    groups: Map<StoreSlug, ResolvedLine[]>,
    address: { postalCode: string; country?: string | null },
    paymentMethod: PaymentMethod,
  ): Promise<Map<StoreSlug, CourierRate>> {
    const rates = new Map<StoreSlug, CourierRate>();
    if (!this.shipping?.courierRate) return rates;
    for (const [store, lines] of groups) {
      const rate = await this.shipping.courierRate(
        store,
        lines.map((l) => ({ productId: l.product.id, qty: l.qty })),
        address,
        paymentMethod,
      );
      if (rate) rates.set(store, rate);
    }
    return rates;
  }

  /**
   * What checkout will charge for delivery to this address, per store and in
   * total. Uses the same rules as placeOrder, so the amounts match.
   */
  async quoteShipping(input: ShippingQuoteInput): Promise<ShippingQuoteResult> {
    if (!input.items.length) throw new BadRequestError('Cart is empty');
    const address = { postalCode: input.pincode, country: 'India' };
    const groups = await this.resolveLines(input.items, input.originStore);
    const rates = await this.courierRatesFor(groups, address, input.paymentMethod);

    const stores: ShippingQuoteResult['stores'] = [];
    for (const [store, lines] of groups) {
      const subtotal = round2(lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0));
      const settings = await this.shippingSettings(store);
      const { freeShippingThreshold } = settings;
      const rate = rates.get(store) ?? null;
      stores.push({
        store,
        subtotal,
        freeShippingThreshold,
        shippingFee: await this.computeShippingFee(store, subtotal, rate?.rate ?? null),
        courierName: rate?.courierName ?? null,
        etaDays: rate?.etaDays ?? null,
        courierPriced: rate !== null && deliveryPriceMode(settings) === 'courier',
      });
    }
    const etas = stores.map((s) => s.etaDays).filter((d): d is number => d !== null);
    return {
      pincode: input.pincode,
      paymentMethod: input.paymentMethod,
      shippingFee: round2(stores.reduce((sum, s) => sum + s.shippingFee, 0)),
      etaDays: etas.length ? Math.max(...etas) : null,
      stores,
    };
  }

  /**
   * Cancels exactly once and returns stock to the shared inventory. Used by
   * both customer and admin cancellation so neither path can drift.
   */
  private async cancelWithRestock(
    order: OrderEntity,
    opts: {
      reason: string;
      actor: OrderEventActor;
      adminUserId: string | null;
      paymentStatus?: PaymentStatus;
    },
    tx: PrismaTransactionClient,
  ): Promise<OrderEntity> {
    // Payment status is left alone unless the admin set it explicitly: money
    // goes back through a refund, never by relabelling the order. The
    // conditional update locks the row, so `cancelled` is current (a payment
    // captured a moment ago is visible here).
    const cancelled = await this.orderRepo.cancelOrder(
      order.id,
      {
        paymentStatus: opts.paymentStatus,
        cancelReason: opts.reason,
        cancelledAt: new Date(),
      },
      tx,
    );
    if (!cancelled) {
      throw new ConflictError('Order is already cancelled');
    }

    if (this.affiliate) {
      await this.affiliate.onOrderCancelled(order.id, opts.reason, tx);
    }

    const refunds = await this.refundRepo.findByOrder(order.id, tx);
    // Units already returned by processed refunds must not be added twice.
    const alreadyRestocked = restockedQtyByItem(
      refunds,
      (r) => r.status === 'PROCESSED' && r.restocked,
    );

    const notRestocked: string[] = [];
    const ctx = {
      reason: 'ORDER_CANCEL' as const,
      store: order.store,
      orderId: order.id,
      adminUserId: opts.adminUserId,
    };

    for (const item of cancelled.items) {
      const qty = item.qty - (alreadyRestocked.get(item.id) ?? 0);
      const failed = await restockOrderItem(
        { productRepo: this.productRepo, inventoryService: this.inventoryService },
        item,
        qty,
        ctx,
        tx,
      );
      if (failed) notRestocked.push(failed);
    }

    // A paid order that is cancelled owes the customer whatever has not
    // already been refunded; queue that for an admin to process.
    if (PAID_STATES.includes(cancelled.paymentStatus)) {
      const committed = refunds
        .filter((r) => r.status !== 'REJECTED')
        .reduce((sum, r) => sum + r.amount, 0);
      const owed = round2(cancelled.total - committed);
      if (owed > 0) {
        await this.refundRepo.create(
          {
            orderId: order.id,
            amount: owed,
            reason: `Order cancelled: ${opts.reason}`,
            restockItems: [],
            requestedById: opts.adminUserId,
          },
          tx,
        );
      }
    }

    await this.orderRepo.addStatusEvent(
      {
        orderId: order.id,
        fromStatus: order.orderStatus,
        toStatus: 'CANCELLED',
        actor: opts.actor,
        adminUserId: opts.adminUserId,
        note: notRestocked.length
          ? `${opts.reason}. Not restocked (manual check needed): ${notRestocked.join(', ')}`
          : opts.reason,
      },
      tx,
    );

    return cancelled;
  }
}
