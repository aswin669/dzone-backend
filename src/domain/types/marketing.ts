import type { ProductEntity, StoreSlug } from './catalog';

export type CouponType = 'PERCENTAGE' | 'FIXED';

export interface BannerEntity {
  id: string;
  store: StoreSlug;
  title: string;
  subtitle: string | null;
  ctaText: string | null;
  ctaUrl: string | null;
  desktopImage: string;
  mobileImage: string | null;
  sortOrder: number;
  isActive: boolean;
  schedule: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FlashSaleEntity {
  id: string;
  store: StoreSlug;
  name: string;
  discountPercent: number;
  productIds: string[];
  startTime: Date;
  endTime: Date;
  isActive: boolean;
  itemsSold: number;
  totalSalesRevenue: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface FlashSaleWithProducts extends FlashSaleEntity {
  products: ProductEntity[];
}

export interface LimitedDealProductSummary {
  id: string;
  name: string;
  slug?: string;
  image: string;
  price?: number;
  stock?: number;
  categoryId?: string;
}

export interface LimitedDealEntity {
  id: string;
  store: StoreSlug;
  productId: string;
  product?: LimitedDealProductSummary;
  dealPrice: number;
  originalPrice: number;
  endTime: Date;
  isActive: boolean;
  stockClaimed: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CouponEntity {
  id: string;
  code: string;
  store: StoreSlug | null;
  /** The influencer it belongs to; null for a coupon open to every customer. */
  influencerId: string | null;
  type: CouponType;
  value: number;
  minOrder: number;
  maxDiscount: number | null;
  usageLimit: number | null;
  /** How often one customer may use it; null is unlimited. */
  perCustomerLimit: number | null;
  usedCount: number;
  expiryDate: Date;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CouponValidationResult {
  valid: true;
  code: string;
  type: CouponType;
  value: number;
  discount: number;
}
