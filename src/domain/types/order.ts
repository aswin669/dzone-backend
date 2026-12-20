import type { StoreSlug } from './catalog';

export type PaymentMethod = 'COD' | 'ONLINE';

export type PaymentStatus =
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED';

export type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PROCESSING'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELLED';

export interface ShippingAddress {
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface TrackingStage {
  name: string;
  time: string;
  done: boolean;
  desc: string;
}

export interface OrderItemEntity {
  id: string;
  orderId: string;
  productId: string;
  name: string;
  size: string | null;
  color: string | null;
  price: number;
  qty: number;
  image: string;
}

/** An ONLINE order not yet paid: when it must be paid by, and why the last attempt failed. */
export interface AwaitingPaymentInfo {
  /** After this the order is cancelled and its stock released. */
  payBy: Date;
  /** The gateway's reason for the latest failed attempt; null when none failed. */
  lastError: string | null;
}

export interface OrderEntity {
  id: string;
  checkoutId: string | null;
  orderNumber: string;
  store: StoreSlug;
  userId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: ShippingAddress;
  subtotal: number;
  discount: number;
  couponCode: string | null;
  shippingFee: number;
  total: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  courier: string | null;
  awb: string | null;
  trackingUrl: string | null;
  currentStage: number;
  trackingStages: TrackingStage[] | null;
  cancelReason: string | null;
  cancelledAt: Date | null;
  invoiceNumber: string | null;
  invoicedAt: Date | null;
  items: OrderItemEntity[];
  createdAt: Date;
  updatedAt: Date;
  /** Set on customer-facing responses for ONLINE orders awaiting payment. */
  awaitingPayment?: AwaitingPaymentInfo | null;
}

export type OrderEventActor = 'CUSTOMER' | 'ADMIN' | 'SYSTEM';

export interface OrderStatusEventEntity {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actor: OrderEventActor;
  adminUserId: string | null;
  adminName: string | null;
  note: string | null;
  createdAt: Date;
}

export interface AdminOrderDetail extends OrderEntity {
  user: {
    id: string;
    name: string | null;
    email: string;
    phone: string | null;
  } | null;
  statusHistory: OrderStatusEventEntity[];
  refunds: RefundEntity[];
  payments: PaymentEntity[];
  /** total minus every refund that is not rejected. */
  refundableAmount: number;
}

export interface OrderTrackingInfo {
  id: string;
  orderNumber: string;
  store: StoreSlug;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  courier: string | null;
  awb: string | null;
  trackingUrl: string | null;
  currentStage: number;
  trackingStages: TrackingStage[] | null;
  cancelledAt: Date | null;
  createdAt: Date;
  /** Pay-by time only: paying needs the signed-in order view (no checkout id here). */
  awaitingPayment?: AwaitingPaymentInfo | null;
  items: Array<
    Pick<
      OrderItemEntity,
      'id' | 'name' | 'size' | 'color' | 'price' | 'qty' | 'image'
    >
  >;
}

export interface CheckoutResult {
  checkoutId: string;
  grandTotal: number;
  orders: OrderEntity[];
}

export type RefundStatus = 'PENDING' | 'PROCESSING' | 'PROCESSED' | 'REJECTED';
export type RefundMethod = 'GATEWAY' | 'MANUAL';

export interface RefundRestockItem {
  orderItemId: string;
  qty: number;
}

export interface RefundEntity {
  id: string;
  orderId: string;
  amount: number;
  reason: string;
  status: RefundStatus;
  method: RefundMethod | null;
  restockItems: RefundRestockItem[];
  restocked: boolean;
  gatewayRefundId: string | null;
  /** From refund webhooks: pending, processed or failed. */
  gatewayStatus: string | null;
  gatewayStatusAt: Date | null;
  reference: string | null;
  note: string | null;
  requestedById: string | null;
  requestedByName: string | null;
  processedById: string | null;
  processedByName: string | null;
  createdAt: Date;
  processedAt: Date | null;
}

export type PaymentGatewayName = 'RAZORPAY';
export type PaymentAttemptStatus = 'CREATED' | 'PAID';

export interface PaymentEntity {
  id: string;
  checkoutId: string;
  gateway: PaymentGatewayName;
  gatewayOrderId: string;
  gatewayPaymentId: string | null;
  amount: number;
  currency: string;
  status: PaymentAttemptStatus;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}
