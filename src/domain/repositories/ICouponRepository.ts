import type { PrismaTransactionClient } from '../../utils/transaction';
import type { StoreSlug } from '../types/catalog';
import type { CouponEntity, CouponType } from '../types/marketing';

export interface CouponFilter {
  store?: StoreSlug;
  isActive?: boolean;
  search?: string;
}

export interface CreateCouponData {
  code: string;
  store?: StoreSlug | null;
  type: CouponType;
  value: number;
  minOrder?: number;
  maxDiscount?: number | null;
  usageLimit?: number | null;
  perCustomerLimit?: number | null;
  expiryDate: Date;
  isActive?: boolean;
}

export type UpdateCouponData = Partial<CreateCouponData>;

export interface CreateCouponRedemptionData {
  couponId: string;
  orderId: string;
  checkoutId: string;
  userId: string | null;
  email: string;
  discount: number;
}

export interface ICouponRepository {
  findMany(filter: CouponFilter): Promise<CouponEntity[]>;
  findById(id: string): Promise<CouponEntity | null>;
  findByCode(
    code: string,
    tx?: PrismaTransactionClient,
  ): Promise<CouponEntity | null>;
  /**
   * Atomically claims one use of the coupon. Returns false if the coupon is
   * inactive or its usage limit was reached (including by a concurrent order).
   */
  consumeUsage(id: string, tx: PrismaTransactionClient): Promise<boolean>;
  /** Checkouts in which this customer (account or email) used the coupon, not counting cancelled orders. */
  countCustomerUses(
    couponId: string,
    customer: { userId: string | null; email: string | null },
    tx?: PrismaTransactionClient,
  ): Promise<number>;
  createRedemption(
    data: CreateCouponRedemptionData,
    tx: PrismaTransactionClient,
  ): Promise<void>;
  /**
   * Gives back the coupon use of an order that was never paid: removes its
   * redemption and, once no order of its checkout still holds one, the use
   * claimed for that checkout.
   */
  releaseRedemption(orderId: string, tx: PrismaTransactionClient): Promise<void>;
  create(data: CreateCouponData): Promise<CouponEntity>;
  update(id: string, data: UpdateCouponData): Promise<CouponEntity>;
  delete(id: string): Promise<void>;
}
