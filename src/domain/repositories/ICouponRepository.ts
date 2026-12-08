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
  expiryDate: Date;
  isActive?: boolean;
}

export type UpdateCouponData = Partial<CreateCouponData>;

export interface ICouponRepository {
  findMany(filter: CouponFilter): Promise<CouponEntity[]>;
  findById(id: string): Promise<CouponEntity | null>;
  findByCode(code: string): Promise<CouponEntity | null>;
  create(data: CreateCouponData): Promise<CouponEntity>;
  update(id: string, data: UpdateCouponData): Promise<CouponEntity>;
  delete(id: string): Promise<void>;
}
