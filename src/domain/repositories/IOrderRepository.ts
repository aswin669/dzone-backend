import type { PrismaTransactionClient } from '../../utils/transaction';
import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type {
  AdminOrderDetail,
  OrderEntity,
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

export interface IOrderRepository {
  create(
    data: CreateOrderData,
    tx?: PrismaTransactionClient,
  ): Promise<OrderEntity>;
  findByUser(userId: string, store?: StoreSlug): Promise<OrderEntity[]>;
  findById(id: string): Promise<OrderEntity | null>;
  findByIdAndUser(id: string, userId: string): Promise<OrderEntity | null>;
  findByOrderNumber(orderNumber: string): Promise<OrderTrackingInfo | null>;
  findAdminDetailById(id: string): Promise<AdminOrderDetail | null>;
  findAdminMany(filter: AdminOrderFilter): Promise<PaginatedResult<OrderEntity>>;
  updateStatus(
    id: string,
    data: UpdateOrderTrackingData,
  ): Promise<OrderEntity>;
  cancelOrder(
    id: string,
    data: {
      paymentStatus: PaymentStatus;
      cancelReason: string;
      cancelledAt: Date;
    },
    tx: PrismaTransactionClient,
  ): Promise<OrderEntity>;
}
