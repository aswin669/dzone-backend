import type {
  CouponFilter,
  CreateCouponData,
  UpdateCouponData,
} from '../repositories/ICouponRepository';
import type { StoreSlug } from '../types/catalog';
import type {
  CouponEntity,
  CouponValidationResult,
} from '../types/marketing';

export interface ValidateCouponInput {
  code: string;
  store?: StoreSlug;
  subtotal: number;
}

export interface ICouponService {
  validateCoupon(input: ValidateCouponInput): Promise<CouponValidationResult>;
  listCoupons(filter: CouponFilter): Promise<CouponEntity[]>;
  createCoupon(input: CreateCouponData): Promise<CouponEntity>;
  updateCoupon(id: string, input: UpdateCouponData): Promise<CouponEntity>;
  deleteCoupon(id: string): Promise<void>;
}
