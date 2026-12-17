import type { AffiliateReferralInput } from '../types/affiliate';
import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type {
  AdminOrderDetail,
  CheckoutResult,
  OrderEntity,
  OrderStatus,
  OrderTrackingInfo,
  PaymentMethod,
  PaymentStatus,
  ShippingAddress,
  TrackingStage,
} from '../types/order';

export interface PlaceOrderItemInput {
  productId: string;
  originStore?: StoreSlug;
  size?: string | null;
  color?: string | null;
  qty: number;
}

export interface PlaceOrderInput {
  originStore?: StoreSlug;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: ShippingAddress;
  paymentMethod: PaymentMethod;
  couponCode?: string | null;
  /** Referral captured from ?ref=CODE on any storefront. */
  affiliate?: AffiliateReferralInput | null;
  items: PlaceOrderItemInput[];
}

export interface AdminOrderListInput {
  store?: StoreSlug;
  orderStatus?: OrderStatus;
  paymentStatus?: PaymentStatus;
  search?: string;
  page?: number;
  limit?: number;
}

export interface UpdateOrderStatusInput {
  orderStatus?: OrderStatus;
  paymentStatus?: PaymentStatus;
  courier?: string | null;
  awb?: string | null;
  currentStage?: number;
  trackingStages?: TrackingStage[] | null;
  /** Used only when orderStatus is CANCELLED. */
  cancelReason?: string;
}

export interface OrderActor {
  adminUserId: string | null;
}

export interface IOrderService {
  placeOrder(
    userId: string | null,
    input: PlaceOrderInput,
    guestCartId?: string | null,
  ): Promise<CheckoutResult>;
  getMyOrders(userId: string, store?: StoreSlug): Promise<OrderEntity[]>;
  getMyOrderById(userId: string, orderId: string): Promise<OrderEntity>;
  trackByOrderNumber(orderNumber: string): Promise<OrderTrackingInfo>;
  expireUnpaidOrder(orderId: string, reason: string): Promise<boolean>;
  advanceFromCarrier(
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
  ): Promise<OrderEntity | null>;
  cancelMyOrder(
    userId: string,
    orderId: string,
    reason?: string,
  ): Promise<OrderEntity>;
  listAdminOrders(
    input: AdminOrderListInput,
  ): Promise<PaginatedResult<OrderEntity>>;
  getAdminOrderDetail(id: string): Promise<AdminOrderDetail>;
  updateOrderStatus(
    id: string,
    input: UpdateOrderStatusInput,
    actor: OrderActor,
  ): Promise<OrderEntity>;
}
