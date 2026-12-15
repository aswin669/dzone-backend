import type { PrismaTransactionClient } from '../../utils/transaction';
import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type {
  AdminOrderDetail,
  OrderEntity,
  OrderEventActor,
  OrderStatus,
  OrderTrackingInfo,
  PaymentMethod,
  PaymentStatus,
  ShippingAddress,
  TrackingStage,
} from '../types/order';

export interface CreateOrderItemData {
  productId: string;
  name: string;
  size: string | null;
  color: string | null;
  price: number;
  qty: number;
  image: string;
}

export interface CreateOrderData {
  checkoutId: string;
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
  couponId: string | null;
  shippingFee: number;
  total: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  items: CreateOrderItemData[];
}

export interface AdminOrderFilter {
  store?: StoreSlug;
  orderStatus?: OrderStatus;
  paymentStatus?: PaymentStatus;
  search?: string;
  page: number;
  limit: number;
}

export interface UpdateOrderTrackingData {
  orderStatus?: OrderStatus;
  paymentStatus?: PaymentStatus;
  courier?: string | null;
  awb?: string | null;
  currentStage?: number;
  trackingStages?: TrackingStage[] | null;
}

export interface CreateOrderStatusEventData {
  orderId: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actor: OrderEventActor;
  adminUserId?: string | null;
  note?: string | null;
}

export interface IOrderRepository {
  create(
    data: CreateOrderData,
    tx?: PrismaTransactionClient,
  ): Promise<OrderEntity>;
  addStatusEvent(
    data: CreateOrderStatusEventData,
    tx?: PrismaTransactionClient,
  ): Promise<void>;
  findByUser(userId: string, store?: StoreSlug): Promise<OrderEntity[]>;
  findById(
    id: string,
    tx?: PrismaTransactionClient,
  ): Promise<OrderEntity | null>;
  findByIdAndUser(id: string, userId: string): Promise<OrderEntity | null>;
  findByOrderNumber(orderNumber: string): Promise<OrderTrackingInfo | null>;
  findAdminDetailById(id: string): Promise<AdminOrderDetail | null>;
  findAdminMany(filter: AdminOrderFilter): Promise<PaginatedResult<OrderEntity>>;
  updateStatus(
    id: string,
    data: UpdateOrderTrackingData,
    tx?: PrismaTransactionClient,
  ): Promise<OrderEntity>;
  /**
   * Marks the order CANCELLED only if it is not already cancelled. Returns null
   * when another request cancelled it first, so the caller must not restock.
   */
  cancelOrder(
    id: string,
    data: {
      paymentStatus: PaymentStatus;
      cancelReason: string;
      cancelledAt: Date;
    },
    tx: PrismaTransactionClient,
  ): Promise<OrderEntity | null>;
}
