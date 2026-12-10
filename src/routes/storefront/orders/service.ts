import crypto from 'crypto';

import type { IAuditAndOperationsRepository } from '../../../domain/repositories/IAuditRepository';
import type { ICartRepository } from '../../../domain/repositories/ICartRepository';
import type {
  CreateOrderItemData,
  IOrderRepository,
} from '../../../domain/repositories/IOrderRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type {
  AdminOrderListInput,
  IOrderService,
  PlaceOrderInput,
  UpdateOrderStatusInput,
} from '../../../domain/services/IOrderService';
import type { PaginatedResult, StoreSlug } from '../../../domain/types/catalog';
import type {
  AdminOrderDetail,
  CheckoutResult,
  OrderEntity,
  OrderTrackingInfo,
} from '../../../domain/types/order';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../../../utils/errors';
import { runTransaction } from '../../../utils/transaction';

export class OrderService implements IOrderService {
  constructor(
    private readonly orderRepo: IOrderRepository,
    private readonly productRepo: IProductRepository,
    private readonly cartRepo?: ICartRepository,
    private readonly auditRepo?: IAuditAndOperationsRepository,
  ) {}

  async placeOrder(
    userId: string | null,
    input: PlaceOrderInput,
    guestCartId: string | null = null,
  ): Promise<CheckoutResult> {
    if (!input.items.length) {
      throw new BadRequestError('Cart is empty');
    }

    const createdOrders = await runTransaction(async (tx) => {
      const groupedByStore = new Map<StoreSlug, CreateOrderItemData[]>();

      for (const item of input.items) {
        const product = await this.productRepo.findById(item.productId, tx);
        if (!product || product.status !== 'Active') {
          throw new BadRequestError(`Product unavailable: ${item.productId}`);
        }

        const qty = item.qty;
        let unitPrice = product.price;
        const variants = product.variants ?? [];
        let matchedSize = item.size ?? null;
        let matchedColor = item.color ?? null;

        if (variants.length > 0) {
          const variant = variants.find(
            (v) =>
              (matchedSize === null || v.size === matchedSize) &&
              (matchedColor === null || v.color === matchedColor),
          );
          if (!variant) {
            throw new BadRequestError(
              `Requested variant not found for ${product.name}`,
            );
          }

          const decrementedVariant =
            await this.productRepo.decrementVariantStock(variant.id, qty, tx);
          if (!decrementedVariant) {
            throw new BadRequestError(
              `Insufficient stock for ${product.name}`,
            );
          }

          if (variant.price !== null) {
            unitPrice = variant.price;
          }
          matchedSize = variant.size;
          matchedColor = variant.color;
        }

        const decrementedProduct = await this.productRepo.decrementProductStock(
          product.id,
          qty,
          tx,
        );
        if (!decrementedProduct) {
          throw new BadRequestError(`Insufficient stock for ${product.name}`);
        }

        const itemStore: StoreSlug =
          item.originStore && product.stores.includes(item.originStore)
            ? item.originStore
            : input.originStore && product.stores.includes(input.originStore)
              ? input.originStore
              : product.stores[0];

        const storeItems = groupedByStore.get(itemStore) ?? [];
        storeItems.push({
          productId: product.id,
          name: product.name,
          size: matchedSize,
          color: matchedColor,
          price: unitPrice,
          qty,
          image: product.image,
        });
        groupedByStore.set(itemStore, storeItems);
      }

      const checkoutId = `CHK-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const orders: OrderEntity[] = [];

      for (const [store, storeItems] of groupedByStore.entries()) {
        const subtotal = Number(
          storeItems.reduce((sum, i) => sum + i.price * i.qty, 0).toFixed(2),
        );
        const freeThreshold = store === 'dream-decore' ? 2499 : 999;
        const baseFee = store === 'dream-decore' ? 199 : 99;
        const shippingFee = subtotal >= freeThreshold ? 0 : baseFee;
        const total = Number((subtotal + shippingFee).toFixed(2));
        const prefix =
          store === 'dream-decore' ? 'DD' : store === 'd-zone' ? 'DZ' : 'DM';
        const suffix = crypto.randomInt(10000, 99999);
        const orderNumber = `${prefix}-${suffix}-${crypto.randomBytes(1).toString('hex').toUpperCase()}`;

        const order = await this.orderRepo.create(
          {
            checkoutId,
            orderNumber,
            store,
            userId,
            customerName: input.customerName,
            customerEmail: input.customerEmail,
            customerPhone: input.customerPhone,
            shippingAddress: input.shippingAddress,
            subtotal,
            discount: 0,
            couponCode: input.couponCode ?? null,
            shippingFee,
            total,
            paymentMethod: input.paymentMethod,
            paymentStatus: input.paymentMethod === 'COD' ? 'PENDING' : 'PAID',
            orderStatus: 'CONFIRMED',
            items: storeItems,
          },
          tx,
        );
        orders.push(order);
      }

      if (this.cartRepo && (userId || guestCartId)) {
        const cartId = await this.cartRepo.findCartId(
          { userId, guestId: guestCartId },
          tx,
        );
        if (cartId) {
          await this.cartRepo.clearCart(cartId, tx);
        }
      }

      return orders;
    });

    const grandTotal = Number(
      createdOrders.reduce((sum, o) => sum + o.total, 0).toFixed(2),
    );

    if (this.auditRepo) {
      for (const order of createdOrders) {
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
      orders: createdOrders,
    };
  }

  async getMyOrders(
    userId: string,
    store?: StoreSlug,
  ): Promise<OrderEntity[]> {
    return this.orderRepo.findByUser(userId, store);
  }

  async getMyOrderById(userId: string, orderId: string): Promise<OrderEntity> {
    const order = await this.orderRepo.findById(orderId);
    if (!order) {
      throw new NotFoundError('Order not found');
    }
    if (order.userId !== userId) {
      throw new ForbiddenError('You do not have access to this order');
    }
    return order;
  }

  async trackByOrderNumber(orderNumber: string): Promise<OrderTrackingInfo> {
    const order = await this.orderRepo.findByOrderNumber(orderNumber);
    if (!order) {
      throw new NotFoundError(`Order ${orderNumber} not found`);
    }
    return order;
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

    if (!['PENDING', 'CONFIRMED', 'PROCESSING'].includes(order.orderStatus)) {
      throw new BadRequestError(
        `Cannot cancel order in ${order.orderStatus} status`,
      );
    }

    return runTransaction(async (tx) => {
      for (const item of order.items) {
        const product = await this.productRepo.findById(item.productId, tx);
        if (!product) continue;

        const variants = product.variants ?? [];
        if (variants.length > 0) {
          const variant = variants.find(
            (v) => v.size === item.size && v.color === item.color,
          );
          if (variant) {
            await this.productRepo.incrementVariantStock(
              variant.id,
              item.qty,
              tx,
            );
          }
        }

        await this.productRepo.incrementProductStock(product.id, item.qty, tx);
      }

      return this.orderRepo.cancelOrder(
        order.id,
        {
          paymentStatus:
            order.paymentStatus === 'PAID' ? 'REFUNDED' : order.paymentStatus,
          cancelReason: reason?.trim() || 'Cancelled by customer',
          cancelledAt: new Date(),
        },
        tx,
      );
    });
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
  ): Promise<OrderEntity> {
    const existing = await this.orderRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Order not found');
    }
    return this.orderRepo.updateStatus(id, input);
  }
}
