import type { StoreSlug } from './catalog';

export type PaymentMethod = 'COD' | 'ONLINE';

export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';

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
  currentStage: number;
  trackingStages: TrackingStage[] | null;
  cancelReason: string | null;
  cancelledAt: Date | null;
  items: OrderItemEntity[];
  createdAt: Date;
  updatedAt: Date;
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
}

export interface OrderTrackingInfo {
  id: string;
  orderNumber: string;
  store: StoreSlug;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  courier: string | null;
  awb: string | null;
  currentStage: number;
  trackingStages: TrackingStage[] | null;
  cancelledAt: Date | null;
  createdAt: Date;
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
